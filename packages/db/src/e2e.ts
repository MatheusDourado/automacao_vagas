import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { CareerDatabase } from "./database.ts";
import { idSchema, timestampSchema } from "./inputs.ts";
import { actions, applications, approvals, artifacts, events, heartbeats, jobs } from "./schema.ts";

const imm = { behavior: "immediate" } as const;

const artifactSchema = z.strictObject({
  id: idSchema,
  applicationId: idSchema,
  kind: z.enum(["cv_pdf", "cv_json", "email"]),
  path: idSchema,
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  generator: z.json(),
  at: timestampSchema,
});

/** Idempotent by sha256: identical content returns the stored row. */
export function insertArtifact(db: CareerDatabase, input: z.input<typeof artifactSchema>) {
  const { at, ...a } = artifactSchema.parse(input);
  return db.transaction((tx) => {
    tx.insert(artifacts)
      .values({ ...a, createdAt: at })
      .onConflictDoNothing({ target: artifacts.sha256 })
      .run();
    const row = tx.select().from(artifacts).where(eq(artifacts.sha256, a.sha256)).get();
    if (!row) throw new Error("Inserted artifact not found");
    return row;
  }, imm);
}

const approvalSchema = z.strictObject({
  id: idSchema,
  applicationId: idSchema,
  artifactSetHash: idSchema,
  nonce: idSchema,
  expiresAt: timestampSchema,
  at: timestampSchema,
});

/** A new approval supersedes any still-pending one of the same application. */
export function createApproval(db: CareerDatabase, input: z.input<typeof approvalSchema>) {
  const { at, ...a } = approvalSchema.parse(input);
  return db.transaction((tx) => {
    tx.update(approvals)
      .set({ status: "superseded", decidedAt: at })
      .where(and(eq(approvals.applicationId, a.applicationId), eq(approvals.status, "pending")))
      .run();
    return tx
      .insert(approvals)
      .values({ ...a, status: "pending", createdAt: at })
      .returning()
      .get();
  }, imm);
}

const decideSchema = z.strictObject({
  nonce: idSchema,
  decision: z.enum(["approved", "rejected"]),
  by: idSchema,
  at: timestampSchema,
});

export type DecideResult =
  | { ok: true; approval: typeof approvals.$inferSelect; changed: boolean }
  | { ok: false; error: "not_found" | "expired" | "superseded" };

/** Only pending, unexpired approvals change; a repeat returns the stored decision (changed: false). */
export function decideApproval(
  db: CareerDatabase,
  input: z.input<typeof decideSchema>,
): DecideResult {
  const { nonce, decision, by, at } = decideSchema.parse(input);
  return db.transaction((tx): DecideResult => {
    const row = tx.select().from(approvals).where(eq(approvals.nonce, nonce)).get();
    if (!row) return { ok: false, error: "not_found" };
    if (row.status === "approved" || row.status === "rejected")
      return { ok: true, approval: row, changed: false };
    if (row.status === "superseded") return { ok: false, error: "superseded" };
    if (row.status === "expired" || row.expiresAt <= at) {
      tx.update(approvals).set({ status: "expired" }).where(eq(approvals.id, row.id)).run();
      return { ok: false, error: "expired" };
    }
    const approval = tx
      .update(approvals)
      .set({ status: decision, decidedAt: at, decidedBy: by })
      .where(eq(approvals.id, row.id))
      .returning()
      .get();
    return { ok: true, approval, changed: true };
  }, imm);
}

const actionSchema = z.strictObject({
  id: idSchema,
  applicationId: idSchema,
  approvalId: idSchema,
  idempotencyKey: idSchema,
  destination: idSchema,
  dryRun: z.boolean(),
  at: timestampSchema,
});

/** Idempotent by key; refuses to queue without an approved approval. */
export function enqueueAction(db: CareerDatabase, input: z.input<typeof actionSchema>) {
  const { at, dryRun, ...a } = actionSchema.parse(input);
  return db.transaction((tx) => {
    const approval = tx.select().from(approvals).where(eq(approvals.id, a.approvalId)).get();
    if (approval?.status !== "approved") throw new Error("Approval is not approved");
    tx.insert(actions)
      .values({ ...a, kind: "send_email", status: "queued", dryRun: dryRun ? 1 : 0, createdAt: at })
      .onConflictDoNothing({ target: actions.idempotencyKey })
      .run();
    const row = tx.select().from(actions).where(eq(actions.idempotencyKey, a.idempotencyKey)).get();
    if (!row) throw new Error("Enqueued action not found");
    return row;
  }, imm);
}

const finishSchema = z.strictObject({ id: idSchema, at: timestampSchema });
const completeSchema = finishSchema.extend({ externalId: idSchema });
const failSchema = finishSchema.extend({ error: idSchema });

/** Both return false (no change) unless the action is still queued. */
export function completeAction(db: CareerDatabase, input: z.input<typeof completeSchema>) {
  const { id, at, externalId } = completeSchema.parse(input);
  return (
    db
      .update(actions)
      .set({ status: "done", externalId, doneAt: at })
      .where(and(eq(actions.id, id), eq(actions.status, "queued")))
      .run().changes === 1
  );
}

export function failAction(db: CareerDatabase, input: z.input<typeof failSchema>) {
  const { id, at, error } = failSchema.parse(input);
  return (
    db
      .update(actions)
      .set({ status: "failed", error, doneAt: at })
      .where(and(eq(actions.id, id), eq(actions.status, "queued")))
      .run().changes === 1
  );
}

export function beat(db: CareerDatabase, component: string, info: unknown, at: string) {
  const row = z
    .strictObject({ component: idSchema, info: z.json().optional(), at: timestampSchema })
    .parse({ component, info, at });
  db.insert(heartbeats)
    .values({ ...row, info: row.info ?? null })
    .onConflictDoUpdate({
      target: heartbeats.component,
      set: { at: row.at, info: row.info ?? null },
    })
    .run();
}

/** Stores the fit assessment on an application (score 0..1 plus criteria). */
export function setAssessment(
  db: CareerDatabase,
  applicationId: string,
  score: number,
  assessment: unknown,
) {
  db.update(applications)
    .set({ score, assessment })
    .where(eq(applications.id, applicationId))
    .run();
}

// Dashboard reads.
export function funnelCounts(db: CareerDatabase): Record<string, number> {
  const rows = db
    .select({ status: applications.status, n: sql<number>`count(*)` })
    .from(applications)
    .groupBy(applications.status)
    .all();
  return Object.fromEntries(rows.map((r) => [r.status, r.n]));
}

export function recentApplications(db: CareerDatabase, limit = 50) {
  return db
    .select({
      id: applications.id,
      status: applications.status,
      score: applications.score,
      updatedAt: applications.updatedAt,
      title: jobs.title,
      company: jobs.company,
      url: jobs.url,
    })
    .from(applications)
    .innerJoin(jobs, eq(jobs.id, applications.jobId))
    .orderBy(desc(applications.updatedAt), desc(applications.id))
    .limit(limit)
    .all();
}

export function recentEvents(db: CareerDatabase, limit = 50) {
  return db.select().from(events).orderBy(desc(events.at), desc(events.id)).limit(limit).all();
}

export function listHeartbeats(db: CareerDatabase) {
  return db.select().from(heartbeats).all();
}

export function discoveredApplications(db: CareerDatabase) {
  return db
    .select({ app: applications, job: jobs })
    .from(applications)
    .innerJoin(jobs, eq(jobs.id, applications.jobId))
    .where(eq(applications.status, "discovered"))
    .all();
}

const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
export const ARTIFACT_FILES = { pdf: "cv.pdf", json: "cv.json", email: "email.json" } as const;

/** Existing version numbers (`v<n>` directories) under an application's artifact directory. */
export const artifactVersions = (base: string) =>
  existsSync(base)
    ? readdirSync(base)
        .map((d) => /^v(\d+)$/.exec(d)?.[1])
        .filter((n): n is string => n !== undefined)
        .map(Number)
        .sort((a, b) => b - a)
    : [];

/**
 * Current artifact set of an application: the three files of its highest complete `v<n>` directory,
 * hashed from disk (not from the DB) so a tampered file changes the hash. Undefined if none.
 * (Rows can't locate the version: artifacts.sha256 is unique, so an identical redraft reuses old rows.)
 */
export function currentArtifactSet(db: CareerDatabase, applicationId: string) {
  const pdf = db
    .select()
    .from(artifacts)
    .where(and(eq(artifacts.applicationId, applicationId), eq(artifacts.kind, "cv_pdf")))
    .get();
  if (!pdf) return undefined;
  const base = dirname(dirname(pdf.path));
  for (const n of artifactVersions(base)) {
    const dir = join(base, `v${n}`);
    const paths = Object.fromEntries(
      Object.entries(ARTIFACT_FILES).map(([k, f]) => [k, join(dir, f)]),
    ) as Record<keyof typeof ARTIFACT_FILES, string>;
    try {
      const hashes = Object.values(paths).map((p) => sha256(readFileSync(p)));
      return { dir, paths, hash: artifactSetHash(hashes) };
    } catch {} // incomplete version: try the previous one
  }
  return undefined;
}

export const artifactSetHash = (hashes: string[]) => sha256([...hashes].sort().join("\n"));

export function belowThresholdApplications(db: CareerDatabase) {
  return db.select().from(applications).where(eq(applications.status, "below_threshold")).all();
}

/** Applications awaiting a draft: `drafting` (revision requested) or `scored` (passed the cutoff), best score first. */
export function draftableApplications(db: CareerDatabase) {
  return db
    .select({
      id: applications.id,
      version: applications.version,
      status: applications.status,
      company: jobs.company,
      title: jobs.title,
      sourceId: jobs.sourceId,
    })
    .from(applications)
    .innerJoin(jobs, eq(jobs.id, applications.jobId))
    .where(inArray(applications.status, ["drafting", "scored"]))
    .orderBy(desc(applications.score))
    .all();
}

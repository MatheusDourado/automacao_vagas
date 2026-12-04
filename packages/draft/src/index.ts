import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { evidenceIndex, type MasterProfile } from "@careerops/contracts";
import { atsReport, checkPdf, readPdfText, renderCv } from "@careerops/cv";
import {
  applications,
  artifactVersions,
  type CareerDatabase,
  createApproval,
  currentArtifactSet,
  events,
  insertArtifact,
  jobs,
  transition,
} from "@careerops/db";
import { jobLang, type Llm, tailorCv, validateFidelity, writeEmail } from "@careerops/writer";
import { eq, sql } from "drizzle-orm";

export const APPROVAL_TTL_MS = 72 * 3600_000;

export type DraftDeps = {
  llm: Llm;
  profile: MasterProfile;
  dataRoot: string;
  /** What produced the text (provider/model/fallback); stored in artifacts, shown on the card. */
  generator?: () => { provider: string; model: string; fallback?: boolean };
  now?: () => Date;
  render?: typeof renderCv;
  check?: typeof checkPdf;
};
export type DraftResult =
  | { ok: true; approvalId: string; dir: string; fidelity: { cv: number; email: number } }
  | { ok: false; error: string };

const CLAIM = "rascunho iniciado";
const CLAIM_TTL_MS = 15 * 60_000; // a crashed run frees the application after this
export const DRAFT_BUSY = "rascunho já em andamento";

/** True while another run holds a recent draft claim on an application in `drafting`. */
export function draftInFlight(db: CareerDatabase, applicationId: string, at: Date) {
  const last = db
    .select()
    .from(events)
    .where(eq(events.applicationId, applicationId))
    .orderBy(sql`rowid desc`)
    .limit(1)
    .get();
  return (
    last?.actor === "draft" &&
    last.detail === CLAIM &&
    at.getTime() - Date.parse(last.at) < CLAIM_TTL_MS
  );
}

/** scored (or drafting, after a revision request) → pending_approval, or draft_failed with the error as event detail. */
export async function draftApplication(
  db: CareerDatabase,
  applicationId: string,
  deps: DraftDeps,
): Promise<DraftResult> {
  const now = deps.now ?? (() => new Date());
  const row = db
    .select({ app: applications, job: jobs })
    .from(applications)
    .innerJoin(jobs, eq(jobs.id, applications.jobId))
    .where(eq(applications.id, applicationId))
    .get();
  if (!row) throw new Error(`candidatura inexistente: ${applicationId}`);
  // Claim = optimistic transition into `drafting` (scored→drafting or drafting→drafting, bumps the version).
  // A fresh claim event by another run means it is already being drafted (bot sweep vs pipeline).
  if (row.app.status !== "scored" && row.app.status !== "drafting")
    throw new Error(`status ${row.app.status} não permite rascunho`);
  if (row.app.status === "drafting" && draftInFlight(db, applicationId, now()))
    return { ok: false, error: DRAFT_BUSY };
  const claim = transition(db, {
    applicationId,
    expectedVersion: row.app.version,
    to: "drafting",
    actor: "draft",
    at: now().toISOString(),
    detail: CLAIM,
  });
  if (!claim.ok) return { ok: false, error: DRAFT_BUSY };
  const version = claim.version;
  const step = (to: "pending_approval" | "draft_failed", detail?: string) =>
    transition(db, {
      applicationId,
      expectedVersion: version,
      to,
      actor: "draft",
      at: now().toISOString(),
      ...(detail && { detail }),
    });

  try {
    const { job } = row;
    const evidence = evidenceIndex(deps.profile);
    const rawJob = {
      sourceId: job.sourceId,
      externalId: job.externalId,
      company: job.company,
      title: job.title,
      url: job.url,
      description: job.description,
    };
    const lang = jobLang(rawJob); // decided once: CV, e-mail and template share it
    const tailored = await tailorCv(rawJob, deps.profile, evidence, deps.llm, lang);
    const email = await writeEmail(rawJob, deps.profile, evidence, deps.llm, lang);
    const n = Math.max(0, ...artifactVersions(join(deps.dataRoot, "artifacts", applicationId))) + 1;
    const dir = join(deps.dataRoot, "artifacts", applicationId, `v${n}`);
    const rendered = (deps.render ?? renderCv)(deps.profile, tailored, dir, lang);
    (deps.check ?? checkPdf)(rendered.pdfPath, tailored);
    const ats = atsReport(
      readPdfText(rendered.pdfPath),
      `${job.title}\n${job.description}`,
      tailored,
      lang,
    );
    if (!ats.languageOk)
      throw new Error(`idioma inconsistente (${lang}): ${ats.languageIssues.join("; ")}`);
    const cvData = JSON.parse(readFileSync(rendered.jsonPath, "utf8")) as object;
    writeFileSync(
      rendered.jsonPath,
      JSON.stringify({ ...cvData, ats, generator: deps.generator?.() }, null, 2),
    );
    const emailPath = join(dir, "email.json");
    writeFileSync(emailPath, JSON.stringify(email, null, 2));

    const at = now().toISOString();
    const generator = deps.generator?.() ?? { provider: "claude", model: "sonnet" };
    for (const [kind, path] of [
      ["cv_pdf", rendered.pdfPath],
      ["cv_json", rendered.jsonPath],
      ["email", emailPath],
    ] as const)
      insertArtifact(db, {
        id: `${applicationId}:v${n}:${kind}`,
        applicationId,
        kind,
        path,
        sha256: createHash("sha256").update(readFileSync(path)).digest("hex"),
        generator,
        at,
      });
    const set = currentArtifactSet(db, applicationId);
    if (!set) throw new Error("conjunto de artefatos incompleto");
    const approval = createApproval(db, {
      id: randomUUID(),
      applicationId,
      artifactSetHash: set.hash,
      nonce: randomBytes(16).toString("hex"),
      expiresAt: new Date(now().getTime() + APPROVAL_TTL_MS).toISOString(),
      at,
    });
    const t = step("pending_approval");
    if (!t.ok) throw new Error(`transição para pending_approval falhou: ${t.error}`);
    return {
      ok: true,
      approvalId: approval.id,
      dir,
      fidelity: {
        cv: validateFidelity(tailored, evidence, deps.profile).length,
        email: validateFidelity(email, evidence, deps.profile).length,
      },
    };
  } catch (error) {
    const message = (error as Error).message.slice(0, 500);
    step("draft_failed", message);
    return { ok: false, error: message };
  }
}

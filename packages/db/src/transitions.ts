import {
  type ApplicationStatus,
  applicationStatusSchema,
  jobFactsSchema,
  rawJobSchema,
} from "@careerops/contracts";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { CareerDatabase } from "./database.ts";
import { idSchema, timestampSchema } from "./inputs.ts";
import { applications, events, jobs } from "./schema.ts";

const createSchema = z.strictObject({
  applicationId: idSchema,
  jobId: idSchema,
  job: rawJobSchema,
  facts: jobFactsSchema.optional(),
  at: timestampSchema,
});

export function createApplication(db: CareerDatabase, input: z.input<typeof createSchema>) {
  const { applicationId, jobId, job, facts, at } = createSchema.parse(input);
  db.transaction(
    (tx) => {
      tx.insert(jobs)
        .values({ id: jobId, ...job, ...(facts && { facts }) })
        .run();
      tx.insert(applications)
        .values({
          id: applicationId,
          jobId,
          status: "discovered",
          version: 0,
          updatedAt: at,
        })
        .run();
      tx.insert(events)
        .values({
          id: `${applicationId}:0`,
          applicationId,
          from: null,
          to: "discovered",
          actor: "import",
          at,
        })
        .run();
    },
    { behavior: "immediate" },
  );
}

const transitionSchema = z.strictObject({
  applicationId: idSchema,
  expectedVersion: z.number().int().nonnegative(),
  to: applicationStatusSchema,
  actor: idSchema,
  at: timestampSchema,
  detail: z.string().optional(),
});

// RFC 4.3 restricted to the e2e slice (ADR 0005); snoozed/sent/discarded have no exit yet.
const allowed: Record<ApplicationStatus, readonly ApplicationStatus[]> = {
  discovered: ["filtered_out", "scored"],
  scored: ["below_threshold", "drafting"],
  filtered_out: [],
  below_threshold: ["scored", "drafting"], // scored: cutoff lowered; drafting: manual request from the dashboard
  drafting: ["pending_approval", "draft_failed", "drafting"], // drafting→drafting = draft claim (optimistic, bumps version)
  draft_failed: [],
  pending_approval: ["approved", "discarded", "snoozed", "drafting", "submitted_manually"],
  approved: ["sending"],
  discarded: [],
  snoozed: [],
  sending: ["sent", "action_failed"],
  sent: ["submitted_manually"],
  submitted_manually: [],
  action_failed: ["sending"],
};

export type TransitionInput = z.input<typeof transitionSchema>;
export type TransitionResult =
  | { ok: true; version: number }
  | { ok: false; error: "not_found" | "version_conflict" | "invalid_transition" };

export function transition(db: CareerDatabase, input: TransitionInput): TransitionResult {
  const { applicationId, expectedVersion, to, actor, at, detail } = transitionSchema.parse(input);
  return db.transaction(
    (tx): TransitionResult => {
      const current = tx
        .select()
        .from(applications)
        .where(eq(applications.id, applicationId))
        .get();
      if (!current) return { ok: false, error: "not_found" };
      if (current.version !== expectedVersion) return { ok: false, error: "version_conflict" };
      if (!allowed[current.status].includes(to)) return { ok: false, error: "invalid_transition" };
      const version = current.version + 1;
      tx.update(applications)
        .set({ status: to, version, updatedAt: at })
        .where(eq(applications.id, applicationId))
        .run();
      tx.insert(events)
        .values({
          id: `${applicationId}:${version}`,
          applicationId,
          from: current.status,
          to,
          actor,
          at,
          detail: detail ?? null,
        })
        .run();
      return { ok: true, version };
    },
    { behavior: "immediate" },
  );
}

import { randomUUID } from "node:crypto";
import { type JobFacts, jobFactsSchema, type RawJob, rawJobSchema } from "@careerops/contracts";
import {
  applications,
  type CareerDatabase,
  createApplication,
  jobs,
  transition,
} from "@careerops/db";
import { evaluateFilters, type FilterResult, type Preferences } from "@careerops/scoring";
import { and, eq } from "drizzle-orm";

export type IngestItem = { job: RawJob; facts: JobFacts };

export type IngestDetail = { sourceId: string; externalId: string } & (
  | { outcome: "invalid"; issues: string[] }
  | { outcome: "duplicate" }
  | { outcome: "filtered_out"; reasons: Extract<FilterResult, { status: "evaluated" }>["reasons"] }
  | { outcome: "kept" }
  // Inserted and kept in `discovered`, but the filters could not evaluate it.
  | { outcome: "kept_unevaluated"; issues: string[] }
);

type Evaluated = Exclude<IngestDetail, { outcome: "invalid" | "duplicate" }>;

export type IngestResult = {
  inserted: number;
  duplicates: number;
  invalid: number;
  filteredOut: number;
  kept: number;
  details: IngestDetail[];
};

const idText = (value: unknown) => (typeof value === "string" ? value : "");
const identity = (item: unknown) => {
  const job = (item as { job?: Partial<RawJob> } | null)?.job;
  return { sourceId: idText(job?.sourceId), externalId: idText(job?.externalId) };
};

const isUniqueViolation = (error: unknown): boolean => {
  for (let e = error as { code?: string; cause?: unknown } | undefined, i = 0; e && i < 3; i++) {
    if (e.code === "SQLITE_CONSTRAINT_UNIQUE") return true;
    e = e.cause as typeof e;
  }
  return false;
};

/** Evaluates the filters for a `discovered` application and moves it to `filtered_out` on rejection. */
function applyFilters(
  db: CareerDatabase,
  application: { id: string; version: number },
  job: RawJob,
  facts: JobFacts,
  preferences: Preferences,
  now: Date,
): Evaluated {
  const key = { sourceId: job.sourceId, externalId: job.externalId };
  const verdict = evaluateFilters(job, facts, preferences, now);
  if (verdict.status === "invalid")
    return { ...key, outcome: "kept_unevaluated", issues: verdict.issues };
  if (verdict.pass) return { ...key, outcome: "kept" };
  const moved = transition(db, {
    applicationId: application.id,
    expectedVersion: application.version,
    to: "filtered_out",
    actor: "filters",
    at: now.toISOString(),
  });
  if (!moved.ok)
    throw new Error(`Could not move ${application.id} to filtered_out: ${moved.error}`);
  return { ...key, outcome: "filtered_out", reasons: verdict.reasons };
}

/**
 * Persists discovered jobs and applies the eliminatory filters. Idempotent per
 * (sourceId, externalId). Each item is written atomically; the filter transition is a
 * separate transaction, so a crash between them leaves the job in `discovered`. Re-ingesting
 * such a duplicate re-runs the filters on the stored job and facts; a passing duplicate
 * writes nothing. Assumes a single writer: a concurrent insert of the same key is treated
 * as a duplicate. Other database errors propagate; earlier items stay persisted.
 */
export function ingest(
  db: CareerDatabase,
  items: readonly unknown[],
  preferences: Preferences,
  now: Date,
): IngestResult {
  const at = now.toISOString(); // throws RangeError on an invalid date
  const result: IngestResult = {
    inserted: 0,
    duplicates: 0,
    invalid: 0,
    filteredOut: 0,
    kept: 0,
    details: [],
  };

  const duplicate = (job: RawJob) => {
    result.duplicates++;
    const row = db
      .select({ job: jobs, application: applications })
      .from(jobs)
      .innerJoin(applications, eq(applications.jobId, jobs.id))
      .where(and(eq(jobs.sourceId, job.sourceId), eq(jobs.externalId, job.externalId)))
      .get();
    const { id: _id, facts: _facts, ...fields } = row?.job ?? {};
    const stored = rawJobSchema.safeParse(fields);
    const storedFacts = jobFactsSchema.safeParse(row?.job.facts ?? {});
    if (row?.application.status === "discovered" && stored.success && storedFacts.success) {
      const detail = applyFilters(
        db,
        row.application,
        stored.data,
        storedFacts.data,
        preferences,
        now,
      );
      if (detail.outcome === "filtered_out") {
        result.filteredOut++;
        result.details.push(detail);
        return;
      }
    }
    result.details.push({
      sourceId: job.sourceId,
      externalId: job.externalId,
      outcome: "duplicate",
    });
  };

  for (const item of items) {
    const { sourceId, externalId } = identity(item);
    const raw = item as { job?: unknown; facts?: unknown } | null;
    const job = rawJobSchema.safeParse(raw?.job);
    const facts = jobFactsSchema.safeParse(raw?.facts);
    if (!job.success || !facts.success) {
      const issues = [...(job.error?.issues ?? []), ...(facts.error?.issues ?? [])].map(
        (issue) => `${issue.path.join(".")}: ${issue.message}`,
      );
      result.invalid++;
      result.details.push({ sourceId, externalId, outcome: "invalid", issues });
      continue;
    }

    const exists = db
      .select({ id: jobs.id })
      .from(jobs)
      .where(and(eq(jobs.sourceId, job.data.sourceId), eq(jobs.externalId, job.data.externalId)))
      .get();
    if (exists) {
      duplicate(job.data);
      continue;
    }

    const applicationId = randomUUID();
    try {
      createApplication(db, {
        applicationId,
        jobId: randomUUID(),
        job: job.data,
        facts: facts.data,
        at,
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      duplicate(job.data);
      continue;
    }
    result.inserted++;

    const detail = applyFilters(
      db,
      { id: applicationId, version: 0 },
      job.data,
      facts.data,
      preferences,
      now,
    );
    if (detail.outcome === "filtered_out") result.filteredOut++;
    else result.kept++;
    result.details.push(detail);
  }
  return result;
}

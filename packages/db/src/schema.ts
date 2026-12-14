import type { ApplicationStatus, JobFacts } from "@careerops/contracts";
import { index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const jobs = sqliteTable(
  "jobs",
  {
    id: text("id").primaryKey(),
    sourceId: text("source_id").notNull(),
    externalId: text("external_id").notNull(),
    company: text("company").notNull(),
    title: text("title").notNull(),
    url: text("url").notNull(),
    description: text("description").notNull(),
    facts: text("facts", { mode: "json" }).$type<JobFacts>(),
  },
  (table) => [uniqueIndex("jobs_source_identity").on(table.sourceId, table.externalId)],
);

export const applications = sqliteTable("applications", {
  id: text("id").primaryKey(),
  jobId: text("job_id")
    .notNull()
    .unique()
    .references(() => jobs.id),
  status: text("status").$type<ApplicationStatus>().notNull(),
  version: integer("version").notNull().default(0),
  updatedAt: text("updated_at").notNull(),
  score: real("score"),
  assessment: text("assessment", { mode: "json" }).$type<unknown>(),
});

export const events = sqliteTable("events", {
  id: text("id").primaryKey(),
  applicationId: text("application_id")
    .notNull()
    .references(() => applications.id),
  from: text("from_status").$type<ApplicationStatus>(),
  to: text("to_status").$type<ApplicationStatus>().notNull(),
  actor: text("actor").notNull(),
  at: text("at").notNull(),
  detail: text("detail"),
});

export const tasks = sqliteTable(
  "tasks",
  {
    id: text("id").primaryKey(),
    type: text("type").$type<"assess_fit">().notNull(),
    payload: text("payload", { mode: "json" }).$type<{ jobId: string }>().notNull(),
    dedupeKey: text("dedupe_key").notNull().unique(),
    runAfter: text("run_after").notNull(),
    leaseUntil: text("lease_until"),
    attempts: integer("attempts").notNull().default(0),
  },
  (table) => [index("tasks_ready_idx").on(table.runAfter, table.leaseUntil)],
);

export const artifacts = sqliteTable("artifacts", {
  id: text("id").primaryKey(),
  applicationId: text("application_id")
    .notNull()
    .references(() => applications.id),
  kind: text("kind").$type<"cv_pdf" | "cv_json" | "email">().notNull(),
  path: text("path").notNull(),
  sha256: text("sha256").notNull().unique(),
  generator: text("generator", { mode: "json" }).$type<unknown>().notNull(),
  createdAt: text("created_at").notNull(),
});

export type ApprovalStatus = "pending" | "approved" | "rejected" | "expired" | "superseded";

export const approvals = sqliteTable("approvals", {
  id: text("id").primaryKey(),
  applicationId: text("application_id")
    .notNull()
    .references(() => applications.id),
  artifactSetHash: text("artifact_set_hash").notNull(),
  nonce: text("nonce").notNull().unique(),
  status: text("status").$type<ApprovalStatus>().notNull(),
  expiresAt: text("expires_at").notNull(),
  decidedAt: text("decided_at"),
  decidedBy: text("decided_by"),
  createdAt: text("created_at").notNull(),
});

export const actions = sqliteTable("actions", {
  id: text("id").primaryKey(),
  applicationId: text("application_id")
    .notNull()
    .references(() => applications.id),
  approvalId: text("approval_id")
    .notNull()
    .references(() => approvals.id),
  kind: text("kind").$type<"send_email">().notNull(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  status: text("status").$type<"queued" | "done" | "failed">().notNull(),
  destination: text("destination").notNull(),
  dryRun: integer("dry_run").notNull(),
  externalId: text("external_id"),
  error: text("error"),
  createdAt: text("created_at").notNull(),
  doneAt: text("done_at"),
});

export const heartbeats = sqliteTable("heartbeats", {
  component: text("component").primaryKey(),
  at: text("at").notNull(),
  info: text("info", { mode: "json" }).$type<unknown>(),
});

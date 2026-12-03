import type { ApplicationStatus, JobFacts } from "@careerops/contracts";
import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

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

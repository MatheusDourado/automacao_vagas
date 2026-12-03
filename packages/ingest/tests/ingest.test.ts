import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applications, createApplication, events, jobs, openDatabase } from "@careerops/db";
import { preferencesSchema } from "@careerops/scoring";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ingest } from "../src/index.ts";

const now = new Date("2026-12-03T12:00:00.000Z");
const prefs = preferencesSchema.parse({
  acceptedSeniorities: ["senior"],
  workModes: { hybridLocations: [] },
  acceptedStacks: ["TypeScript"],
  salaryFloor: {
    currency: "XXX",
    period: "month",
    pj: { remote: 1000, hybrid: 1000, onsite: 1000 },
  },
});
const job = (externalId: string) => ({
  sourceId: "synthetic-ats",
  externalId,
  company: "Example",
  title: "Engineer",
  url: `https://example.com/${externalId}`,
  description: "Build things.",
});
const good = { seniority: "senior", workMode: "remote", mainStack: "TypeScript" } as const;
const bad = { ...good, workMode: "onsite", location: "Elsewhere" } as const;

let directory: string;
let db: ReturnType<typeof openDatabase>;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "careerops-ingest-"));
  db = openDatabase(join(directory, "state.sqlite"));
});
afterEach(() => {
  db.$client.close();
  rmSync(directory, { recursive: true, force: true });
});

const statuses = () =>
  db
    .select()
    .from(applications)
    .all()
    .map((a) => a.status);

describe("ingest", () => {
  it("inserts a passing job with its facts and keeps it discovered", () => {
    const result = ingest(db, [{ job: job("1"), facts: good }], prefs, now);
    expect(result).toMatchObject({ inserted: 1, kept: 1, filteredOut: 0 });
    expect(result.details[0]).toMatchObject({ externalId: "1", outcome: "kept" });
    expect(statuses()).toEqual(["discovered"]);
    expect(db.select().from(jobs).get()?.facts).toEqual(good);
    expect(db.select().from(applications).get()?.updatedAt).toBe(now.toISOString());
  });

  it("moves a rejected job to filtered_out with actor filters and returns reasons", () => {
    const result = ingest(db, [{ job: job("1"), facts: bad }], prefs, now);
    expect(result).toMatchObject({ inserted: 1, filteredOut: 1, kept: 0 });
    expect(result.details[0]).toMatchObject({
      outcome: "filtered_out",
      reasons: [{ code: "work_mode_not_accepted" }],
    });
    const app = db.select().from(applications).get();
    expect(app).toMatchObject({ status: "filtered_out", version: 1 });
    const log = db
      .select()
      .from(events)
      .where(eq(events.applicationId, app?.id ?? ""))
      .all();
    expect(log.map((e) => [e.from, e.to, e.actor])).toEqual([
      [null, "discovered", "import"],
      ["discovered", "filtered_out", "filters"],
    ]);
  });

  it("is idempotent on re-ingestion", () => {
    const items = [
      { job: job("1"), facts: good },
      { job: job("2"), facts: bad },
    ];
    ingest(db, items, prefs, now);
    const before = [
      db.select().from(jobs).all(),
      db.select().from(applications).all(),
      db.select().from(events).all(),
    ];
    const again = ingest(db, items, prefs, now);
    expect(again).toMatchObject({
      inserted: 0,
      duplicates: 2,
      invalid: 0,
      filteredOut: 0,
      kept: 0,
    });
    expect(again.details.map((d) => d.outcome)).toEqual(["duplicate", "duplicate"]);
    expect([
      db.select().from(jobs).all(),
      db.select().from(applications).all(),
      db.select().from(events).all(),
    ]).toEqual(before);
  });

  it("counts invalid job or facts and writes nothing", () => {
    const result = ingest(
      db,
      [
        { job: { ...job("1"), url: "not-a-url" }, facts: good },
        { job: job("2"), facts: { workMode: "moon" } },
        null,
      ],
      prefs,
      now,
    );
    expect(result).toMatchObject({ inserted: 0, invalid: 3 });
    expect(result.details[0]).toMatchObject({ outcome: "invalid", externalId: "1" });
    expect(db.select().from(jobs).all()).toEqual([]);
    expect(db.select().from(applications).all()).toEqual([]);
  });

  it("rolls back a failing item without partial rows and keeps earlier items", () => {
    db.$client.exec(`CREATE TRIGGER fail_boom BEFORE INSERT ON applications
      WHEN (SELECT external_id FROM jobs WHERE id = NEW.job_id) = 'boom'
      BEGIN SELECT RAISE(ABORT, 'boom'); END;`);
    expect(() =>
      ingest(
        db,
        [
          { job: job("1"), facts: good },
          { job: job("boom"), facts: good },
        ],
        prefs,
        now,
      ),
    ).toThrow(/boom/);
    expect(
      db
        .select()
        .from(jobs)
        .all()
        .map((j) => j.externalId),
    ).toEqual(["1"]);
    expect(db.select().from(applications).all()).toHaveLength(1);
    expect(db.select().from(events).all()).toHaveLength(1);
  });

  it("re-evaluates a duplicate still in discovered (crash between insert and filter)", () => {
    createApplication(db, {
      applicationId: "app-crash",
      jobId: "job-crash",
      job: job("1"),
      facts: bad,
      at: now.toISOString(),
    });
    const result = ingest(db, [{ job: job("1"), facts: good }], prefs, now);
    expect(result).toMatchObject({ inserted: 0, duplicates: 1, filteredOut: 1 });
    expect(result.details[0]).toMatchObject({ outcome: "filtered_out" });
    expect(db.select().from(applications).get()).toMatchObject({
      status: "filtered_out",
      version: 1,
    });
    const again = ingest(db, [{ job: job("1"), facts: bad }], prefs, now);
    expect(again).toMatchObject({ duplicates: 1, filteredOut: 0 });
    expect(db.select().from(events).all()).toHaveLength(2);
  });

  it("writes nothing for a passing duplicate still in discovered", () => {
    ingest(db, [{ job: job("1"), facts: good }], prefs, now);
    const again = ingest(db, [{ job: job("1"), facts: good }], prefs, now);
    expect(again).toMatchObject({ duplicates: 1, filteredOut: 0 });
    expect(db.select().from(events).all()).toHaveLength(1);
  });

  it("treats the same key twice in one batch as one insert and one duplicate", () => {
    const result = ingest(
      db,
      [
        { job: job("1"), facts: good },
        { job: job("1"), facts: good },
      ],
      prefs,
      now,
    );
    expect(result).toMatchObject({ inserted: 1, duplicates: 1 });
    expect(db.select().from(jobs).all()).toHaveLength(1);
  });
});

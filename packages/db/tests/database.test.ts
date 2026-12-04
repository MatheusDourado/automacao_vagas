import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  applications,
  claimTask,
  createApplication,
  enqueue,
  events,
  jobs,
  openDatabase,
  tasks,
  transition,
} from "../src/index.ts";

const at = "2026-12-03T12:00:00.000Z";
const job = {
  sourceId: "synthetic-ats",
  externalId: "job-123",
  company: "Example",
  title: "Software Engineer",
  url: "https://example.com/jobs/123",
  description: "Build web applications.",
};
const queued = {
  id: "task-1",
  type: "assess_fit" as const,
  payload: { jobId: "job-1" },
  dedupeKey: "assess-fit:job-1",
  runAfter: at,
};

let directory: string;
let filename: string;
let db: ReturnType<typeof openDatabase>;
let connections: ReturnType<typeof openDatabase>[];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "careerops-"));
  filename = join(directory, "state.sqlite");
  db = openDatabase(filename);
  connections = [db];
  createApplication(db, { applicationId: "app-1", jobId: "job-1", job, at });
});

afterEach(() => {
  for (const connection of connections) {
    if (connection.$client.open) connection.$client.close();
  }
  rmSync(directory, { recursive: true, force: true });
});

describe("SQLite persistence and boundaries", () => {
  it("preserves applications, events and pending tasks after closing and reopening", () => {
    enqueue(db, queued);
    db.$client.close();
    const reopened = openDatabase(filename);
    connections.push(reopened);
    expect(reopened.select().from(applications).all()).toEqual([
      {
        id: "app-1",
        jobId: "job-1",
        status: "discovered",
        version: 0,
        updatedAt: at,
        score: null,
        assessment: null,
      },
    ]);
    expect(reopened.select().from(events).all()).toHaveLength(1);
    expect(claimTask(reopened, { now: at, leaseUntil: "2026-12-03T12:01:00.000Z" })).toMatchObject({
      id: "task-1",
      payload: { jobId: "job-1" },
      attempts: 1,
    });
  });

  it("enforces WAL, foreign keys and busy timeout on each connection", () => {
    const second = openDatabase(filename);
    connections.push(second);
    for (const connection of [db, second]) {
      expect(connection.$client.pragma("journal_mode", { simple: true })).toBe("wal");
      expect(connection.$client.pragma("foreign_keys", { simple: true })).toBe(1);
      expect(connection.$client.pragma("busy_timeout", { simple: true })).toBe(5000);
      expect(() =>
        connection
          .insert(applications)
          .values({
            id: "orphan",
            jobId: "missing",
            status: "discovered",
            version: 0,
            updatedAt: at,
          })
          .run(),
      ).toThrow();
    }
  });

  it("rejects invalid jobs without inserting a partial application or event", () => {
    expect(() =>
      createApplication(db, {
        applicationId: "app-invalid",
        jobId: "job-invalid",
        job: { ...job, title: " " },
        at,
      }),
    ).toThrow();
    expect(db.select().from(jobs).all()).toHaveLength(1);
    expect(db.select().from(applications).all()).toHaveLength(1);
    expect(db.select().from(events).all()).toHaveLength(1);
  });

  it("rolls back a new job if inserting its application fails", () => {
    expect(() =>
      createApplication(db, {
        applicationId: "app-1",
        jobId: "job-2",
        job: { ...job, externalId: "job-456" },
        at,
      }),
    ).toThrow();
    expect(db.select().from(jobs).all()).toHaveLength(1);
  });

  it("keeps audit events append-only", () => {
    expect(() => db.delete(events).run()).toThrow();
    expect(() => db.update(events).set({ actor: "rewritten" }).run()).toThrow();
    expect(db.select().from(events).all()).toHaveLength(1);
  });

  it("rejects replacing an audit event and preserves the original contents", () => {
    const original = db.select().from(events).get();
    expect(() =>
      db.$client.exec(`
      INSERT OR REPLACE INTO events (id, application_id, from_status, to_status, actor, at)
      SELECT id, application_id, from_status, to_status, 'rewritten', at FROM events;
    `),
    ).toThrow();
    expect(db.select().from(events).get()).toEqual(original);
  });

  it("opens a fresh database concurrently without applying its migration twice", async () => {
    const freshFilename = join(directory, "fresh.sqlite");
    const gate = new SharedArrayBuffer(4);
    const workers = [1, 2, 3, 4].map(
      () =>
        new Worker(new URL("./open-worker.ts", import.meta.url), {
          workerData: { filename: freshFilename, gate },
        }),
    );
    let ready = 0;
    try {
      const results = workers.map(
        (worker) =>
          new Promise<unknown>((resolve, reject) => {
            worker.on("error", reject);
            worker.on("message", (message) => {
              if (message === "ready") {
                ready += 1;
                if (ready === workers.length) {
                  Atomics.store(new Int32Array(gate), 0, 1);
                  Atomics.notify(new Int32Array(gate), 0);
                }
              } else resolve(message);
            });
            worker.on("exit", (code) => {
              if (code !== 0) reject(new Error(`worker exit ${code}`));
            });
          }),
      );
      expect(await Promise.all(results)).toEqual(["opened", "opened", "opened", "opened"]);
      const fresh = openDatabase(freshFilename);
      connections.push(fresh);
      expect(fresh.$client.prepare("SELECT count(*) AS n FROM __drizzle_migrations").get()).toEqual(
        { n: 4 },
      );
    } finally {
      await Promise.all(workers.map((worker) => worker.terminate()));
    }
  });
});

describe("application transitions", () => {
  it("records each allowed state change with its version and event", () => {
    expect(
      transition(db, {
        applicationId: "app-1",
        expectedVersion: 0,
        to: "scored",
        actor: "test",
        at,
      }),
    ).toEqual({ ok: true, version: 1 });
    expect(
      transition(db, {
        applicationId: "app-1",
        expectedVersion: 1,
        to: "drafting",
        actor: "test",
        at,
      }),
    ).toEqual({ ok: true, version: 2 });
    expect(db.select().from(applications).get()).toMatchObject({ status: "drafting", version: 2 });
    expect(
      db
        .select()
        .from(events)
        .all()
        .map(({ from, to }) => ({ from, to })),
    ).toEqual([
      { from: null, to: "discovered" },
      { from: "discovered", to: "scored" },
      { from: "scored", to: "drafting" },
    ]);
  });

  it.each([
    ["discovered", "drafting"],
    ["filtered_out", "scored"],
    ["below_threshold", "drafting"],
  ] as const)("blocks unsupported transition %s to %s", (from, to) => {
    if (from === "filtered_out")
      transition(db, { applicationId: "app-1", expectedVersion: 0, to: from, actor: "test", at });
    if (from === "below_threshold") {
      transition(db, {
        applicationId: "app-1",
        expectedVersion: 0,
        to: "scored",
        actor: "test",
        at,
      });
      transition(db, { applicationId: "app-1", expectedVersion: 1, to: from, actor: "test", at });
    }
    const prior = db.select().from(applications).get();
    const count = db.select().from(events).all().length;
    expect(
      transition(db, {
        applicationId: "app-1",
        expectedVersion: prior?.version ?? 0,
        to,
        actor: "test",
        at,
      }),
    ).toEqual({ ok: false, error: "invalid_transition" });
    expect(db.select().from(applications).get()).toEqual(prior);
    expect(db.select().from(events).all()).toHaveLength(count);
  });

  it("returns a version conflict to a second author without another event", () => {
    const second = openDatabase(filename);
    connections.push(second);
    transition(db, { applicationId: "app-1", expectedVersion: 0, to: "scored", actor: "one", at });
    expect(
      transition(second, {
        applicationId: "app-1",
        expectedVersion: 0,
        to: "filtered_out",
        actor: "two",
        at,
      }),
    ).toEqual({ ok: false, error: "version_conflict" });
    expect(db.select().from(events).all()).toHaveLength(2);
    expect(db.select().from(applications).get()).toMatchObject({ status: "scored", version: 1 });
  });

  it("reports a missing application explicitly", () => {
    expect(
      transition(db, {
        applicationId: "missing",
        expectedVersion: 0,
        to: "scored",
        actor: "test",
        at,
      }),
    ).toEqual({ ok: false, error: "not_found" });
  });

  it("rolls back the state update when the event cannot be written", () => {
    db.$client.exec(
      "CREATE TRIGGER reject_event BEFORE INSERT ON events BEGIN SELECT RAISE(ABORT, 'test fault'); END",
    );
    expect(() =>
      transition(db, {
        applicationId: "app-1",
        expectedVersion: 0,
        to: "scored",
        actor: "test",
        at,
      }),
    ).toThrow();
    expect(db.select().from(applications).get()).toMatchObject({
      status: "discovered",
      version: 0,
    });
    expect(db.select().from(events).all()).toHaveLength(1);
  });
});

describe("durable task queue", () => {
  it("rejects submillisecond scheduling and leases instead of silently making them earlier", () => {
    expect(() => enqueue(db, { ...queued, runAfter: "2026-12-03T12:00:00.0009Z" })).toThrow();
    expect(db.select().from(tasks).all()).toHaveLength(0);
    enqueue(db, queued);
    expect(() => claimTask(db, { now: at, leaseUntil: "2026-12-03T12:01:00.0009Z" })).toThrow();
    expect(db.select().from(tasks).get()).toMatchObject({ attempts: 0, leaseUntil: null });
  });
  it("returns the original task for a repeated dedupe key", () => {
    enqueue(db, queued);
    expect(
      enqueue(db, { ...queued, id: "task-duplicate", runAfter: "2026-12-04T12:00:00.000Z" }),
    ).toMatchObject({ id: "task-1", runAfter: at, attempts: 0 });
    expect(db.select().from(tasks).all()).toHaveLength(1);
  });

  it("waits for runAfter and an active lease, then reclaims at the expiry boundary", () => {
    enqueue(db, { ...queued, runAfter: "2026-12-03T12:01:00Z" });
    expect(claimTask(db, { now: at, leaseUntil: "2026-12-03T12:01:00.000Z" })).toBeNull();
    expect(
      claimTask(db, { now: "2026-12-03T12:01:00Z", leaseUntil: "2026-12-03T12:02:00Z" }),
    ).toMatchObject({ id: "task-1", attempts: 1, leaseUntil: "2026-12-03T12:02:00.000Z" });
    expect(
      claimTask(db, { now: "2026-12-03T12:01:30Z", leaseUntil: "2026-12-03T12:03:00Z" }),
    ).toBeNull();
    expect(
      claimTask(db, { now: "2026-12-03T12:02:00Z", leaseUntil: "2026-12-03T12:03:00Z" }),
    ).toMatchObject({ id: "task-1", attempts: 2 });
    expect(db.select().from(tasks).all()).toHaveLength(1);
  });

  it.each(["2026-12-03T12:00:00Z", "2026-12-03T11:59:59Z", "invalid"])(
    "rejects invalid lease expiry %s without claiming work",
    (leaseUntil) => {
      enqueue(db, queued);
      expect(() => claimTask(db, { now: at, leaseUntil })).toThrow();
      expect(db.select().from(tasks).get()).toMatchObject({ attempts: 0, leaseUntil: null });
    },
  );

  it("rejects malformed payloads and dates before inserting a task", () => {
    expect(() => enqueue(db, { ...queued, payload: { jobId: "" } })).toThrow();
    expect(() => enqueue(db, { ...queued, runAfter: "yesterday" })).toThrow();
    expect(db.select().from(tasks).all()).toHaveLength(0);
  });

  it("does not hide an unrelated task ID collision", () => {
    enqueue(db, queued);
    expect(() => enqueue(db, { ...queued, dedupeKey: "another-key" })).toThrow();
    expect(db.select().from(tasks).all()).toHaveLength(1);
  });

  it("allows only one of two concurrent consumers to acquire the same task", async () => {
    enqueue(db, queued);
    const gate = new SharedArrayBuffer(4);
    const workers = [1, 2].map(
      () =>
        new Worker(new URL("./claim-worker.ts", import.meta.url), {
          workerData: { filename, gate, now: at, leaseUntil: "2026-12-03T12:01:00.000Z" },
        }),
    );
    try {
      let readyCount = 0;
      const results = workers.map(
        (worker) =>
          new Promise<unknown>((resolve, reject) => {
            worker.on("error", reject);
            worker.on("message", (message) => {
              if (message === "ready") {
                readyCount += 1;
                if (readyCount === workers.length) {
                  Atomics.store(new Int32Array(gate), 0, 1);
                  Atomics.notify(new Int32Array(gate), 0);
                }
              } else {
                resolve(message);
              }
            });
            worker.on("exit", (code) => {
              if (code !== 0) reject(new Error(`worker exit ${code}`));
            });
          }),
      );
      const claims = await Promise.all(results);
      expect(claims.filter((claim) => claim !== null)).toHaveLength(1);
      expect(db.select().from(tasks).where(eq(tasks.id, "task-1")).get()).toMatchObject({
        attempts: 1,
      });
    } finally {
      await Promise.all(workers.map((worker) => worker.terminate()));
    }
  });
});

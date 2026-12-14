import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applicationStatusSchema } from "@careerops/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  applications,
  beat,
  completeAction,
  createApplication,
  createApproval,
  decideApproval,
  enqueueAction,
  events,
  failAction,
  funnelCounts,
  insertArtifact,
  listHeartbeats,
  openDatabase,
  recentApplications,
  recentEvents,
  setAssessment,
  transition,
} from "../src/index.ts";

const at = "2026-12-03T12:00:00.000Z";
const later = "2026-12-03T13:00:00.000Z";
const job = {
  sourceId: "s",
  externalId: "1",
  company: "Example",
  title: "Engineer",
  url: "https://example.com/1",
  description: "Build.",
};
const sha = (c: string) => c.repeat(64);

let directory: string;
let db: ReturnType<typeof openDatabase>;
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "careerops-e2e-"));
  db = openDatabase(join(directory, "state.sqlite"));
  createApplication(db, { applicationId: "app-1", jobId: "job-1", job, at });
});
afterEach(() => {
  db.$client.close();
  rmSync(directory, { recursive: true, force: true });
});

const edges: Record<string, string[]> = {
  discovered: ["filtered_out", "scored"],
  scored: ["below_threshold", "drafting"],
  below_threshold: ["scored", "drafting"],
  drafting: ["pending_approval", "draft_failed", "drafting"],
  pending_approval: ["approved", "discarded", "snoozed", "drafting", "submitted_manually"],
  approved: ["sending"],
  sending: ["sent", "action_failed"],
  action_failed: ["sending"],
  sent: ["submitted_manually"],
};

describe("transition graph", () => {
  const statuses = applicationStatusSchema.options;
  const force = (status: string) =>
    db.$client.prepare("UPDATE applications SET status = ?, version = 0").run(status);
  const pairs = statuses.flatMap((from) => statuses.map((to) => [from, to] as const));
  it.each(pairs)("%s -> %s", (from, to) => {
    force(from);
    const ok = edges[from]?.includes(to) ?? false;
    expect(
      transition(db, { applicationId: "app-1", expectedVersion: 0, to, actor: "t", at }),
    ).toEqual(ok ? { ok: true, version: 1 } : { ok: false, error: "invalid_transition" });
  });
});

describe("migration 0003", () => {
  it("rejects unknown statuses at the SQL level", () => {
    expect(() => db.$client.prepare("UPDATE applications SET status = 'bogus'").run()).toThrow(
      /CHECK/,
    );
  });
  it("keeps events append-only", () => {
    expect(() => db.$client.prepare("DELETE FROM events").run()).toThrow(/append-only/);
  });
});

describe("artifacts, approvals, actions", () => {
  const approval = (id: string, nonce: string, expiresAt = later) =>
    createApproval(db, { id, applicationId: "app-1", artifactSetHash: "h", nonce, expiresAt, at });

  it("dedupes artifacts by sha256", () => {
    const a = {
      id: "a1",
      applicationId: "app-1",
      kind: "cv_pdf" as const,
      path: "x.pdf",
      sha256: sha("a"),
      generator: { m: "t" },
      at,
    };
    expect(insertArtifact(db, a).id).toBe("a1");
    expect(insertArtifact(db, { ...a, id: "a2" }).id).toBe("a1");
    expect(() => insertArtifact(db, { ...a, sha256: "short" })).toThrow();
  });

  it("supersedes the previous pending approval", () => {
    approval("p1", "n1");
    approval("p2", "n2");
    expect(decideApproval(db, { nonce: "n1", decision: "approved", by: "u", at })).toEqual({
      ok: false,
      error: "superseded",
    });
    expect(decideApproval(db, { nonce: "n2", decision: "approved", by: "u", at })).toMatchObject({
      ok: true,
      changed: true,
    });
  });

  it("decides once, idempotently, and expires late decisions", () => {
    approval("p1", "n1");
    const first = decideApproval(db, { nonce: "n1", decision: "approved", by: "u", at });
    const again = decideApproval(db, { nonce: "n1", decision: "rejected", by: "x", at: later });
    expect(first).toMatchObject({ ok: true, changed: true });
    expect(again).toMatchObject({
      ok: true,
      changed: false,
      approval: { status: "approved", decidedBy: "u" },
    });
    approval("p2", "n2");
    expect(decideApproval(db, { nonce: "n2", decision: "approved", by: "u", at: later })).toEqual({
      ok: false,
      error: "expired",
    });
    expect(decideApproval(db, { nonce: "nope", decision: "approved", by: "u", at })).toEqual({
      ok: false,
      error: "not_found",
    });
  });

  it("queues actions idempotently, only for approved approvals, and finishes once", () => {
    approval("p1", "n1");
    const action = {
      id: "x1",
      applicationId: "app-1",
      approvalId: "p1",
      idempotencyKey: "k",
      destination: "t@example.com",
      dryRun: true,
      at,
    };
    expect(() => enqueueAction(db, action)).toThrow(/not approved/);
    decideApproval(db, { nonce: "n1", decision: "approved", by: "u", at });
    expect(enqueueAction(db, action)).toMatchObject({ id: "x1", status: "queued", dryRun: 1 });
    expect(enqueueAction(db, { ...action, id: "x2" }).id).toBe("x1");
    expect(completeAction(db, { id: "x1", externalId: "m1", at })).toBe(true);
    expect(failAction(db, { id: "x1", error: "late", at })).toBe(false);
    expect(completeAction(db, { id: "x1", externalId: "m2", at })).toBe(false);
  });
});

describe("heartbeats and dashboard reads", () => {
  it("upserts heartbeats", () => {
    beat(db, "bot", { v: 1 }, at);
    beat(db, "bot", { v: 2 }, later);
    expect(listHeartbeats(db)).toEqual([{ component: "bot", at: later, info: { v: 2 } }]);
  });

  it("summarises funnel, applications and events", () => {
    setAssessment(db, "app-1", 0.8, [{ name: "required" }]);
    transition(db, {
      applicationId: "app-1",
      expectedVersion: 0,
      to: "scored",
      actor: "t",
      at: later,
    });
    expect(funnelCounts(db)).toEqual({ scored: 1 });
    expect(recentApplications(db)).toEqual([
      expect.objectContaining({
        title: "Engineer",
        company: "Example",
        score: 0.8,
        status: "scored",
      }),
    ]);
    expect(recentEvents(db, 1)[0]).toMatchObject({ to: "scored" });
    expect(db.select().from(applications).get()?.assessment).toEqual([{ name: "required" }]);
    expect(db.select().from(events).all()).toHaveLength(2);
  });
});

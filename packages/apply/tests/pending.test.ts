import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApplication, events, insertArtifact, openDatabase, transition } from "@careerops/db";
import { describe, expect, it } from "vitest";
import { assistPending, type Outcome } from "../src/index.ts";

const at = "2026-12-03T12:00:00.000Z";
const candidate = { name: "Ana", email: "a@example.com", phone: "1", linkedin: "" };

function setup(url: string) {
  const dir = mkdtempSync(join(tmpdir(), "pend-"));
  const db = openDatabase(join(dir, "s.sqlite"));
  createApplication(db, {
    applicationId: "app-1",
    jobId: "job-1",
    job: {
      sourceId: "s",
      externalId: "1",
      company: "Acme <b>",
      title: "Dev",
      url,
      description: "d",
    },
    at,
  });
  for (const [v, to] of [
    [0, "scored"],
    [1, "drafting"],
    [2, "pending_approval"],
    [3, "approved"],
    [4, "sending"],
    [5, "sent"],
  ] as const)
    transition(db, {
      applicationId: "app-1",
      expectedVersion: v,
      to,
      actor: v === 5 ? "executor" : "t",
      at,
    });
  const v1 = join(dir, "artifacts", "app-1", "v1");
  mkdirSync(v1, { recursive: true });
  for (const f of ["cv.pdf", "cv.json", "email.json"]) writeFileSync(join(v1, f), "x");
  insertArtifact(db, {
    id: "a1",
    applicationId: "app-1",
    kind: "cv_pdf",
    path: join(v1, "cv.pdf"),
    sha256: "a".repeat(64),
    generator: {},
    at,
  });
  const calls: { method: string; params: Record<string, unknown> }[] = [];
  const runs: string[] = [];
  const deps = {
    api: async (method: string, params: Record<string, unknown> = {}) =>
      void calls.push({ method, params }),
    chatId: "42",
    candidate,
    dataRoot: dir,
    profileDir: join(dir, "p"),
    now: () => new Date(at),
    run: async (i: { url: string }): Promise<Outcome> => {
      runs.push(i.url);
      return {
        adapter: "gupy",
        status: "pronto para envio manual",
        unanswered: ["Pergunta <1>"],
        filled: [],
        screenshot: join(dir, "s.png"),
      };
    },
  };
  return { db, deps, calls, runs };
}

describe("assistPending", () => {
  it("runs once for a sent gupy job, records an event and sends an escaped photo", async () => {
    const t = setup("https://acme.gupy.io/jobs/1");
    expect(await assistPending(t.db, t.deps)).toBe(1);
    expect(await assistPending(t.db, t.deps)).toBe(0);
    expect(t.runs).toHaveLength(1);
    const ev = t.db
      .select()
      .from(events)
      .all()
      .find((e) => e.actor === "assistant");
    expect(JSON.parse(ev?.detail ?? "{}")).toMatchObject({
      adapter: "gupy",
      status: "pronto para envio manual",
      unanswered: ["Pergunta <1>"],
    });
    expect(t.calls).toHaveLength(1);
    const caption = String(t.calls[0]?.params.caption);
    expect(t.calls[0]?.method).toBe("sendPhoto");
    expect(caption).toContain("Acme &lt;b&gt;");
    expect(caption).toContain("Pergunta &lt;1&gt;");
    expect(caption).toContain("Já me candidatei");
  });

  it("skips jobs without a matching adapter", async () => {
    const t = setup("https://example.com/job");
    expect(await assistPending(t.db, t.deps)).toBe(0);
    expect(t.runs).toHaveLength(0);
  });
});

import { mkdtempSync, rmSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  beat,
  createApplication,
  createApproval,
  decideApproval,
  enqueueAction,
  insertArtifact,
  openDatabase,
  setAssessment,
  transition,
} from "../../../packages/db/src/index.ts";
import { createServer } from "../src/server.ts";
import { maskEmail } from "../src/summary.ts";

const at = "2026-12-03T12:00:00.000Z";
let dir: string;
let db: ReturnType<typeof openDatabase>;
let dash: ReturnType<typeof createServer>;
let base: string;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "dash-"));
  const path = join(dir, "s.sqlite");
  db = openDatabase(path);
  createApplication(db, {
    applicationId: "app-1",
    jobId: "job-1",
    job: { sourceId: "gh", externalId: "1", company: "Acme", title: "Eng", url: "https://x.test/1", description: "d" },
    at,
  });
  setAssessment(db, "app-1", 0.5, {
    score: 0.5,
    criteria: [
      { name: "stack", weight: 0.2, value: 0, justification: "falta", evidenceIds: [] },
      { name: "seniority", weight: 0.15, value: 1, justification: "ok", evidenceIds: [] },
    ],
  });
  insertArtifact(db, { id: "art-1", applicationId: "app-1", kind: "cv_pdf", path: "/secret/cv.pdf", sha256: "a".repeat(64), generator: {}, at });
  createApproval(db, { id: "ap-1", applicationId: "app-1", artifactSetHash: "SETHASH", nonce: "SECRETNONCE", expiresAt: "2027-01-01T00:00:00.000Z", at });
  decideApproval(db, { nonce: "SECRETNONCE", decision: "approved", by: "me", at });
  enqueueAction(db, { id: "act-1", applicationId: "app-1", approvalId: "ap-1", idempotencyKey: "k", destination: "maria@gmail.com", dryRun: true, at });
  beat(db, "worker", null, new Date(Date.now() - 600_000).toISOString());
  dash = createServer({ dbPath: path, port: 0 });
  base = `http://127.0.0.1:${await dash.start()}`;
});
afterEach(async () => {
  await dash.close();
  db.$client.close();
  rmSync(dir, { recursive: true, force: true });
});

const method = (m: string, path: string) =>
  new Promise<number>((resolve, reject) => {
    const r = request(base + path, { method: m }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    r.on("error", reject);
    r.end();
  });

describe("dashboard", () => {
  it("summarises funnel, source, queue, stale heartbeat, gaps and artifact versions", async () => {
    const s = await (await fetch(`${base}/api/summary`)).json();
    expect(s.funnel).toEqual({ discovered: 1 });
    expect(s.bySource).toEqual({ gh: 1 });
    expect(s.queue).toEqual({ queued: 1 });
    expect(s.heartbeats[0]).toMatchObject({ component: "worker", stale: true });
    expect(s.applications[0].gaps).toEqual(["stack"]);
    expect(s.applications[0].artifacts[0]).toMatchObject({ kind: "cv_pdf", version: 1, sha: "a".repeat(12) });
    expect(s.events).toHaveLength(1);
  });

  it("detail masks destination and leaks no nonce, hash or path", async () => {
    const text = await (await fetch(`${base}/api/applications/app-1`)).text();
    expect(text).toContain("m***@gmail.com");
    for (const secret of ["maria", "SECRETNONCE", "SETHASH", "/secret", "a".repeat(64)])
      expect(text).not.toContain(secret);
    expect((await fetch(`${base}/api/applications/nope`)).status).toBe(404);
  });

  it("serves the page and refuses everything else", async () => {
    const page = await fetch(`${base}/`);
    expect(page.headers.get("content-type")).toContain("text/html");
    expect(await method("POST", "/")).toBe(405);
    expect(await method("DELETE", "/api/summary")).toBe(405);
    expect(await method("GET", "/nope")).toBe(404);
    expect(await method("GET", "/artifacts/app-1/cv.pdf")).toBe(404);
    expect(await method("GET", "/../../etc/passwd")).toBe(404);
  });

  it("is read-only and binds to 127.0.0.1 by default", async () => {
    expect(() => dash.server.address() && (dash.server.address() as { address: string }).address).not.toThrow();
    expect((dash.server.address() as { address: string }).address).toBe("127.0.0.1");
    const ro = openDatabase(join(dir, "s.sqlite"), { readonly: true });
    expect(() => ro.$client.prepare("DELETE FROM events").run()).toThrow(/readonly/);
    ro.$client.close();
  });

  it("pushes an SSE update in under 5 s after a new event", async () => {
    const res = await fetch(`${base}/events`);
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    let buf = "";
    const until = async (needle: string, from = 0) => {
      while (buf.indexOf(needle, from) < 0) {
        const { value, done } = await reader.read();
        if (done) throw new Error("stream ended");
        buf += dec.decode(value);
      }
    };
    await until("event: update"); // initial snapshot
    const mark = buf.length;
    const t0 = Date.now();
    transition(db, { applicationId: "app-1", expectedVersion: 0, to: "scored", actor: "t", at: "2026-12-03T12:05:00.000Z" });
    await until('"to":"scored"', mark);
    expect(Date.now() - t0).toBeLessThan(5000);
    await reader.cancel();
  });

  it("masks emails", () => {
    expect(maskEmail("maria@gmail.com")).toBe("m***@gmail.com");
    expect(maskEmail("x")).toBe("x***");
  });
});

describe("access key", () => {
  it("requires the key on every route and accepts it once via ?k= then cookie", async () => {
    const locked = createServer({ dbPath: join(dir, "s.sqlite"), port: 0, accessKey: "s3cret" });
    const url = `http://127.0.0.1:${await locked.start()}`;
    try {
      expect((await fetch(`${url}/`)).status).toBe(401);
      expect((await fetch(`${url}/api/summary`)).status).toBe(401);
      expect((await fetch(`${url}/?k=wrong`)).status).toBe(401);
      const login = await fetch(`${url}/?k=s3cret`, { redirect: "manual" });
      expect(login.status).toBe(302);
      const cookie = login.headers.get("set-cookie") ?? "";
      expect(cookie).toContain("HttpOnly");
      const ok = await fetch(`${url}/api/summary`, { headers: { cookie: cookie.split(";")[0] ?? "" } });
      expect(ok.status).toBe(200);
    } finally {
      await locked.close();
    }
  });
});

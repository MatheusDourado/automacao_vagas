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
import { hashPassword, signSession } from "../src/auth.ts";
import { createServer } from "../src/server.ts";
import { maskEmail } from "../src/summary.ts";

const at = new Date().toISOString(); // "novas hoje" counts from today 00:00 São Paulo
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
    expect(s.newToday).toBe(1);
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

  it("lists jobs with filters, validates params and shows pt-BR in the page", async () => {
    setAssessment(db, "app-1", 0.9, { score: 0.9, criteria: [] });
    transition(db, { applicationId: "app-1", expectedVersion: 0, to: "scored", actor: "t", at });
    createApplication(db, {
      applicationId: "app-2", jobId: "job-2", at,
      job: { sourceId: "remoteok", externalId: "2", company: "Beta", title: "Dev <b>X</b>", url: "https://x.test/2", description: "linha1\nlinha2" },
    });
    const get = (q: string) => fetch(`${base}/api/jobs${q}`);
    const j = await (await get("")).json();
    expect(j.total).toBe(1);
    expect(j.items[0]).toMatchObject({ id: "app-1", status: "scored", score: 0.9, brazil: false });
    expect((await (await get("?query=acme")).json()).total).toBe(1);
    expect((await (await get("?query=zzz")).json()).total).toBe(0);
    expect((await (await get("?br=1")).json()).total).toBe(0);
    expect((await (await get("?mode=remote&source=remoteok")).json()).total).toBe(0);
    for (const bad of ["?limit=101", "?limit=0", "?offset=-1", "?offset=x", "?status=hack", "?mode=x", "?br=2", `?query=${"a".repeat(101)}`])
      expect((await get(bad)).status, bad).toBe(400);
    const d = await (await fetch(`${base}/api/applications/app-2`)).json();
    expect(d).toMatchObject({ description: "linha1\nlinha2", url: "https://x.test/2" });
    const page = await (await fetch(`${base}/`)).text();
    for (const w of ["aguardando aprovação", "Requisitos obrigatórios", "varredura", "America/Sao_Paulo", "noopener noreferrer"])
      expect(page).toContain(w);
  });

  it("masks emails", () => {
    expect(maskEmail("maria@gmail.com")).toBe("m***@gmail.com");
    expect(maskEmail("x")).toBe("x***");
  });
});

describe("login", () => {
  const form = (o: Record<string, string>) => new URLSearchParams(o).toString();
  let url: string;
  let locked: ReturnType<typeof createServer>;
  const post = (path: string, body: string, headers: Record<string, string> = {}) =>
    fetch(`${url}${path}`, {
      method: "POST",
      redirect: "manual",
      body,
      headers: { "content-type": "application/x-www-form-urlencoded", origin: url, ...headers },
    });
  const good = form({ usuario: "ana", senha: "correct horse" });

  beforeEach(async () => {
    const passHash = await hashPassword("correct horse");
    locked = createServer({ dbPath: join(dir, "s.sqlite"), port: 0, auth: { user: "ana", passHash, sessionKey: "k".repeat(32) } });
    url = `http://127.0.0.1:${await locked.start()}`;
  });
  afterEach(() => locked.close());

  it("redirects HTML to /login and answers 401 JSON for API/SSE", async () => {
    const r = await fetch(`${url}/`, { redirect: "manual" });
    expect([r.status, r.headers.get("location")]).toEqual([302, "/login"]);
    expect((await fetch(`${url}/api/summary`)).status).toBe(401);
    expect((await fetch(`${url}/events`)).status).toBe(401);
    expect((await fetch(`${url}/api/jobs`)).status).toBe(401);
    expect((await fetch(`${url}/api/applications/app-1`)).status).toBe(401);
    const page = await fetch(`${url}/login`);
    expect(page.status).toBe(200);
    expect(page.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  });

  it("rejects a wrong password generically, accepts the right one with a signed cookie", async () => {
    const bad = await post("/login", form({ usuario: "ana", senha: "nope" }));
    expect(bad.status).toBe(401);
    expect(await bad.text()).toContain("usuário ou senha inválidos");
    const ok = await post("/login", good);
    expect(ok.status).toBe(302);
    const cookie = ok.headers.get("set-cookie") ?? "";
    for (const f of ["HttpOnly", "Secure", "SameSite=Lax", "Max-Age=2592000"]) expect(cookie).toContain(f);
    const c = cookie.split(";")[0] ?? "";
    expect((await fetch(`${url}/api/summary`, { headers: { cookie: c } })).status).toBe(200);
    // tampered mac, tampered expiry, expired
    expect((await fetch(`${url}/api/summary`, { headers: { cookie: `${c.slice(0, -2)}xx` } })).status).toBe(401);
    expect((await fetch(`${url}/api/summary`, { headers: { cookie: c.replace(/=\d+/, "=99999999999") } })).status).toBe(401);
    const past = signSession("k".repeat(32), "ana", Date.now() - 31 * 24 * 3600_000);
    expect((await fetch(`${url}/api/summary`, { headers: { cookie: `cs=${past}` } })).status).toBe(401);
    const out = await post("/logout", "", { cookie: c });
    expect(out.headers.get("set-cookie")).toContain("Max-Age=0");
  });

  it("serves the PWA shell without a session, with the right content-types", async () => {
    const get = (p: string) => fetch(`${url}${p}`, { redirect: "manual" });
    const man = await get("/manifest.webmanifest");
    expect([man.status, man.headers.get("content-type")]).toEqual([200, "application/manifest+json; charset=utf-8"]);
    expect(await man.json()).toMatchObject({ name: "CareerOps", display: "standalone", start_url: "/", scope: "/", lang: "pt-BR" });
    const sw = await get("/sw.js");
    expect([sw.status, sw.headers.get("content-type")]).toEqual([200, "text/javascript; charset=utf-8"]);
    const off = await get("/offline.html");
    expect([off.status, off.headers.get("content-type")]).toEqual([200, "text/html; charset=utf-8"]);
    expect(await off.text()).toContain("Sem conexão com o Mac");
    for (const n of ["icon-192.png", "icon-512.png", "icon-maskable-512.png"]) {
      const r = await get(`/icons/${n}`);
      expect([r.status, r.headers.get("content-type")]).toEqual([200, "image/png"]);
      expect(r.headers.get("cache-control")).toContain("max-age=31536000");
      expect([...new Uint8Array(await r.arrayBuffer()).slice(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
    }
    expect((await get("/icons/missing.png")).status).toBe(302);
    expect((await get("/icons/..%2Fsrc%2Fauth.ts")).status).toBe(302);
    const csp = (await get("/login")).headers.get("content-security-policy") ?? "";
    for (const d of ["manifest-src 'self'", "img-src 'self'", "worker-src 'self'", "default-src 'none'"]) expect(csp).toContain(d);
    const login = await (await get("/login")).text();
    for (const t of ['rel="manifest"', 'rel="apple-touch-icon"', 'name="theme-color"', "serviceWorker"]) expect(login).toContain(t);
  });

  it("service worker never touches data routes and only falls back for navigations", async () => {
    const src = await (await fetch(`${url}/sw.js`)).text();
    expect(src).not.toMatch(/\/api|\/events|\/login|POST/);
    expect(src).toContain('mode!=="navigate"');
    expect(src).toMatch(/caches\.delete/);
    const shell = /SHELL=(\[.*?\])/.exec(src)?.[1] ?? "";
    expect(JSON.parse(shell)).toEqual(["/offline.html", "/icons/icon-192.png", "/icons/icon-512.png"]);
  });

  it("blocks brute force per IP with 429", async () => {
    const bad = form({ usuario: "ana", senha: "nope" });
    for (let i = 0; i < 5; i++) expect((await post("/login", bad, { "cf-connecting-ip": "1.1.1.1" })).status).toBe(401);
    const r = await post("/login", good, { "cf-connecting-ip": "1.1.1.1" });
    expect(r.status).toBe(429);
    expect(r.headers.get("retry-after")).toBe("900");
    expect((await post("/login", good, { "cf-connecting-ip": "2.2.2.2" })).status).toBe(302);
  });

  it("counts a concurrent burst before the async verify", async () => {
    const bad = form({ usuario: "ana", senha: "nope" });
    const codes = await Promise.all(
      Array.from({ length: 8 }, () => post("/login", bad, { "cf-connecting-ip": "4.4.4.4" })),
    );
    expect(codes.filter((r) => r.status === 429).length).toBeGreaterThanOrEqual(3);
  });

  it("applies the global failure cap across IPs", async () => {
    const bad = form({ usuario: "ana", senha: "nope" });
    for (let i = 0; i < 20; i++) await post("/login", bad, { "cf-connecting-ip": `9.9.9.${i % 10}.${i}` });
    expect((await post("/login", good, { "cf-connecting-ip": "3.3.3.3" })).status).toBe(429);
  });

  it("rejects cross-origin posts, other POSTs, and the old ?k= flow", async () => {
    expect((await post("/login", good, { origin: "https://evil.test" })).status).toBe(403);
    expect((await post("/logout", "", { origin: "https://evil.test" })).status).toBe(403);
    expect((await post("/api/summary", "")).status).toBe(405);
    expect((await post("/", "")).status).toBe(405);
    const k = await fetch(`${url}/?k=anything`, { redirect: "manual" });
    expect([k.status, k.headers.get("location"), k.headers.get("set-cookie")]).toEqual([302, "/login", null]);
  });

  describe("prepare", () => {
    const status = () => (db.$client.prepare("SELECT status FROM applications WHERE id='app-1'").get() as { status: string }).status;
    const cookie = async () => (await post("/login", good)).headers.get("set-cookie")?.split(";")[0] ?? "";
    const prepare = (headers: Record<string, string> = {}, id = "app-1") =>
      fetch(`${url}/api/applications/${id}/prepare`, { method: "POST", headers: { origin: url, ...headers } });

    it("requires a session and a same-origin Origin", async () => {
      expect((await prepare()).status).toBe(401);
      const c = await cookie();
      expect((await prepare({ cookie: c, origin: "https://evil.test" })).status).toBe(403);
      expect((await fetch(`${url}/api/applications/app-1/prepare`, { method: "POST", headers: { cookie: c } })).status).toBe(403);
      expect(status()).toBe("discovered");
    });

    it("moves scored/below_threshold to drafting once (idempotent), 409 otherwise, 404 unknown", async () => {
      const c = await cookie();
      expect(await (await prepare({ cookie: c })).json()).toEqual({ error: "not_eligible", status: "discovered" });
      transition(db, { applicationId: "app-1", expectedVersion: 0, to: "scored", actor: "t", at });
      transition(db, { applicationId: "app-1", expectedVersion: 1, to: "below_threshold", actor: "t", at });
      const [a, b] = await Promise.all([prepare({ cookie: c }), prepare({ cookie: c })]);
      expect([a.status, b.status]).toEqual([200, 200]);
      expect(status()).toBe("drafting");
      const ev = db.$client.prepare("SELECT actor, detail FROM events WHERE to_status='drafting'").all();
      expect(ev).toEqual([{ actor: "painel", detail: "solicitado pelo painel" }]);
      expect((await (await prepare({ cookie: c })).json()).already).toBe(true);
      expect((await prepare({ cookie: c }, "nope")).status).toBe(404);
    });

    it("GET routes never write", async () => {
      const c = await cookie();
      transition(db, { applicationId: "app-1", expectedVersion: 0, to: "scored", actor: "t", at });
      for (const p of ["/api/applications/app-1/prepare", "/api/applications/app-1", "/api/summary", "/api/jobs"])
        await fetch(`${url}${p}`, { headers: { cookie: c } });
      expect(status()).toBe("scored");
    });
  });
});

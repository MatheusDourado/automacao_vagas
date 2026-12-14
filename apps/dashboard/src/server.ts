import { createServer as httpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { openDatabase, transition } from "../../../packages/db/src/index.ts";
import { sameText, SESSION_SECONDS, signSession, validSession, verifyPassword } from "./auth.ts";
import { loginPage, PAGE } from "./page.ts";
import { LABELS } from "./labels.ts";
import { ICONS, MANIFEST, OFFLINE, SW } from "./pwa.ts";
import { changeToken, detail, type JobsQuery, jobs, summary } from "./summary.ts";

export type DashboardAuth = { user: string; passHash: string; sessionKey: string };
export type DashboardOptions = { dbPath: string; port?: number; host?: string; auth?: DashboardAuth | undefined };

const WINDOW_MS = 15 * 60_000;
const PER_IP = 5;
const GLOBAL = 20;

const int = (v: string | null, def: number, max: number) => {
  if (v === null || v === "") return def;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= max ? n : null;
};
const oneOf = (v: string | null, allowed: readonly string[]) => (v ?? "") === "" || allowed.includes(v ?? "");
const flag = (v: string | null) => (v === null || v === "" || v === "0" ? false : v === "1" ? true : null);

/** Validated /api/jobs params; null means 400. */
function jobsQuery(p: URLSearchParams): JobsQuery | null {
  const offset = int(p.get("offset"), 0, 1_000_000);
  const limit = int(p.get("limit"), 30, 100);
  const br = flag(p.get("br"));
  const below = flag(p.get("below"));
  const query = p.get("query") ?? "";
  if (offset === null || limit === null || limit < 1 || br === null || below === null || query.length > 100) return null;
  if (!oneOf(p.get("status"), Object.keys(LABELS.status)) || !oneOf(p.get("source"), Object.keys(LABELS.source)) || !oneOf(p.get("mode"), Object.keys(LABELS.mode))) return null;
  return { query, status: p.get("status") ?? "", source: p.get("source") ?? "", mode: p.get("mode") ?? "", br, below, offset, limit };
}

/**
 * Read-only view of the SQLite state; no route serves files. The single write action is
 * POST /api/applications/:id/prepare (request a draft), through a separate read-write connection.
 */
export function createServer({
  dbPath,
  port = 4310,
  host = "127.0.0.1",
  auth,
}: DashboardOptions) {
  // shortcut: failures are in memory (reset on restart), enough for one user behind a tunnel.
  const fails = new Map<string, number[]>();
  const recent = (ip: string, now: number) => {
    const list = (fails.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
    fails.set(ip, list);
    return list;
  };
  const totalFails = (now: number) => {
    let n = 0;
    for (const ip of [...fails.keys()]) n += recent(ip, now).length;
    return n;
  };
  const db = openDatabase(dbPath, { readonly: true });
  let rw: ReturnType<typeof openDatabase> | undefined; // opened on first prepare request, used only there
  const prepareId = (p: string) => /^\/api\/applications\/([^/]+)\/prepare$/.exec(p)?.[1];
  const clients = new Set<import("node:http").ServerResponse>();
  let token = "";
  let ticks = 0;
  const poll = setInterval(() => {
    if (clients.size === 0) return;
    ticks++;
    try {
      const next = changeToken(db);
      if (next !== token) {
        token = next;
        const frame = `event: update\ndata: ${JSON.stringify(summary(db))}\n\n`;
        for (const c of clients) c.write(frame);
      } else if (ticks % 15 === 0) for (const c of clients) c.write(": hb\n\n");
    } catch {
      // transient lock/IO error: keep the stream and retry on the next tick
    }
  }, 1000);
  poll.unref();

  const server = httpServer(async (req, res) => {
    const send = (code: number, type: string, body: string | Buffer, extra: Record<string, string> = {}) => {
      res.writeHead(code, {
        "content-type": type,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        // PWA additions: manifest-src (manifest), img-src (icons/apple-touch-icon), worker-src (service worker),
        // script-src 'self' (worker fallback in browsers that ignore worker-src; sw.js is same-origin only).
        "content-security-policy":
          "default-src 'none'; style-src 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; manifest-src 'self'; img-src 'self'; worker-src 'self'; form-action 'self'; frame-ancestors 'none'",
        ...extra,
      });
      res.end(body);
    };
    const json = (code: number, body: unknown, extra?: Record<string, string>) =>
      send(code, "application/json; charset=utf-8", JSON.stringify(body), extra);
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname;
    const prepare = req.method === "POST" ? prepareId(path) : undefined;
    const post = req.method === "POST" && (path === "/login" || path === "/logout" || !!prepare);
    if (!post && req.method !== "GET" && req.method !== "HEAD") {
      res.setHeader("allow", "GET, HEAD");
      return json(405, { error: "method_not_allowed" });
    }
    const redirect = (to: string, cookie?: string) => {
      res.writeHead(302, { location: to, "cache-control": "no-store", ...(cookie && { "set-cookie": cookie }) });
      res.end();
    };
    // Public PWA shell (no personal data); the browser fetches it without credentials.
    if (path === "/manifest.webmanifest") return send(200, "application/manifest+json; charset=utf-8", MANIFEST, { "cache-control": "no-cache" });
    if (path === "/sw.js") return send(200, "text/javascript; charset=utf-8", SW, { "cache-control": "no-cache" });
    if (path === "/offline.html") return send(200, "text/html; charset=utf-8", OFFLINE, { "cache-control": "no-cache" });
    const icon = /^\/icons\/([\w-]+\.png)$/.exec(path)?.[1];
    if (icon && Object.hasOwn(ICONS, icon))
      return send(200, "image/png", ICONS[icon] as Buffer, { "cache-control": "public, max-age=31536000, immutable" });
    const COOKIE = "HttpOnly; Secure; SameSite=Lax; Path=/";
    if (auth) {
      if (post) {
        // CSRF: browsers always send Origin (or Referer) on form posts; it must name this host.
        const from = req.headers.origin ?? req.headers.referer;
        let ok = false;
        try {
          ok = !!from && !!req.headers.host && new URL(from).host === req.headers.host;
        } catch {
          // malformed Origin: stays rejected
        }
        if (!ok) return json(403, { error: "forbidden" });
        if (prepare) {
          if (!validSession(auth.sessionKey, auth.user, req.headers.cookie)) return json(401, { error: "unauthorized" });
          try {
            rw ??= openDatabase(dbPath);
            const id = decodeURIComponent(prepare);
            const request = () => {
              const app = rw!.$client.prepare("SELECT status, version FROM applications WHERE id = ?").get(id) as { status: string; version: number } | undefined;
              if (!app) return { code: 404, body: { error: "not_found" } };
              if (app.status === "drafting") return { code: 200, body: { ok: true, status: "drafting", already: true } };
              if (app.status !== "scored" && app.status !== "below_threshold")
                return { code: 409, body: { error: "not_eligible", status: app.status } };
              const t = transition(rw!, {
                applicationId: id, expectedVersion: app.version, to: "drafting", actor: "painel",
                at: new Date().toISOString(), detail: "solicitado pelo painel",
              });
              return t.ok ? { code: 200, body: { ok: true, status: "drafting" } } : null;
            };
            // a lost race re-reads once: the winner usually left it in `drafting` (idempotent) or ineligible (409)
            const r = request() ?? request();
            return r ? json(r.code, r.body) : json(409, { error: "conflict" });
          } catch {
            return json(500, { error: "internal" });
          }
        }
        if (path === "/logout") return redirect("/login", `cs=; ${COOKIE}; Max-Age=0`);
        const ip = String(req.headers["cf-connecting-ip"] ?? req.socket.remoteAddress);
        const now = Date.now();
        if (recent(ip, now).length >= PER_IP || totalFails(now) >= GLOBAL)
          return json(429, { error: "too_many_attempts" }, { "retry-after": String(WINDOW_MS / 1000) });
        // Count the attempt before the async scrypt verify, so a concurrent burst cannot skip the limit.
        recent(ip, now).push(now);
        let raw = "";
        for await (const chunk of req) {
          raw += chunk;
          if (raw.length > 4096) return json(413, { error: "too_large" });
        }
        const form = new URLSearchParams(raw);
        const userOk = sameText(form.get("usuario") ?? "", auth.user);
        const passOk = await verifyPassword(form.get("senha") ?? "", auth.passHash);
        if (!(userOk && passOk)) return send(401, "text/html; charset=utf-8", loginPage(true));
        const mine = fails.get(ip);
        const at = mine?.lastIndexOf(now) ?? -1;
        if (mine && at >= 0) mine.splice(at, 1); // success does not count as a failure
        return redirect("/", `cs=${signSession(auth.sessionKey, auth.user)}; ${COOKIE}; Max-Age=${SESSION_SECONDS}`);
      }
      if (path === "/login") return send(200, "text/html; charset=utf-8", loginPage());
      if (!validSession(auth.sessionKey, auth.user, req.headers.cookie)) {
        if (path.startsWith("/api/") || path === "/events") return json(401, { error: "unauthorized" });
        return redirect("/login");
      }
    }
    try {
      if (path === "/") return send(200, "text/html; charset=utf-8", PAGE);
      if (path === "/api/summary") return json(200, summary(db));
      if (path === "/api/jobs") {
        const q = jobsQuery(url.searchParams);
        return q ? json(200, jobs(db, q)) : json(400, { error: "bad_request" });
      }
      const m = /^\/api\/applications\/([^/]+)$/.exec(path);
      if (m?.[1]) {
        const found = detail(db, decodeURIComponent(m[1]));
        return found ? json(200, found) : json(404, { error: "not_found" });
      }
      if (path === "/events") {
        res.writeHead(200, {
          "content-type": "text/event-stream",
          // no-transform/x-accel-buffering + 2 KB padding: proxies (the cloudflared tunnel) otherwise buffer SSE
          "cache-control": "no-store, no-transform",
          "x-accel-buffering": "no",
          connection: "keep-alive",
        });
        res.write(`:${" ".repeat(2048)}\n\n`);
        res.write(`event: update\ndata: ${JSON.stringify(summary(db))}\n\n`);
        token ||= changeToken(db);
        clients.add(res);
        res.on("close", () => clients.delete(res));
        return;
      }
    } catch {
      return json(500, { error: "internal" });
    }
    json(404, { error: "not_found" });
  });

  return {
    server,
    start: () =>
      new Promise<number>((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => resolve((server.address() as AddressInfo).port));
      }),
    close: () =>
      new Promise<void>((resolve) => {
        clearInterval(poll);
        for (const c of clients) c.end();
        server.close(() => {
          db.$client.close();
          rw?.$client.close();
          resolve();
        });
        server.closeAllConnections();
      }),
  };
}

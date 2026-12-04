import { createHash, timingSafeEqual } from "node:crypto";
import { createServer as httpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { openDatabase } from "../../../packages/db/src/index.ts";
import { PAGE } from "./page.ts";
import { changeToken, detail, summary } from "./summary.ts";

export type DashboardOptions = { dbPath: string; port?: number; host?: string; accessKey?: string | undefined };

const digest = (s: string) => createHash("sha256").update(s).digest();
const cookieKey = (header: string | undefined) =>
  /(?:^|;\s*)cdk=([^;]+)/.exec(header ?? "")?.[1];

/** Read-only view of the SQLite state. Nothing here writes, and no route serves files. */
export function createServer({
  dbPath,
  port = 4310,
  host = "127.0.0.1",
  accessKey,
}: DashboardOptions) {
  // With accessKey (remote access through a tunnel), every route needs it: ?k= once, then an HttpOnly cookie.
  const allowed = (given: string | undefined | null) =>
    !accessKey || (!!given && timingSafeEqual(digest(given), digest(accessKey)));
  const db = openDatabase(dbPath, { readonly: true });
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

  const server = httpServer((req, res) => {
    const send = (code: number, type: string, body: string) => {
      res.writeHead(code, {
        "content-type": type,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'",
      });
      res.end(body);
    };
    const json = (code: number, body: unknown) =>
      send(code, "application/json; charset=utf-8", JSON.stringify(body));
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.setHeader("allow", "GET, HEAD");
      return json(405, { error: "method_not_allowed" });
    }
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname;
    const k = url.searchParams.get("k");
    if (k !== null && allowed(k)) {
      res.writeHead(302, {
        location: path,
        "set-cookie": `cdk=${encodeURIComponent(k)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`,
      });
      return res.end();
    }
    const fromCookie = cookieKey(req.headers.cookie);
    if (!allowed(fromCookie ? decodeURIComponent(fromCookie) : undefined))
      return send(401, "text/plain; charset=utf-8", "acesso negado");
    try {
      if (path === "/") return send(200, "text/html; charset=utf-8", PAGE);
      if (path === "/api/summary") return json(200, summary(db));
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
          resolve();
        });
        server.closeAllConnections();
      }),
  };
}

import { readFileSync } from "node:fs";
import { basename } from "node:path";

export type Fetch = typeof fetch;
export type Api = (
  method: string,
  params?: Record<string, unknown>,
  file?: { field: string; path: string },
) => Promise<unknown>;

/** Bot API client over an injected fetch. Errors never carry the URL (it embeds the token). */
export function telegramApi(token: string, f: Fetch = fetch): Api {
  return async (method, params = {}, file) => {
    let init: RequestInit;
    if (file) {
      const form = new FormData();
      for (const [k, v] of Object.entries(params))
        form.set(k, typeof v === "string" ? v : JSON.stringify(v));
      form.set(file.field, new Blob([readFileSync(file.path)]), basename(file.path));
      init = { method: "POST", body: form };
    } else {
      init = {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(params),
      };
    }
    const res = await f(`https://api.telegram.org/bot${token}/${method}`, init);
    const body = (await res.json()) as { ok: boolean; result?: unknown; description?: string };
    if (!body.ok) throw new Error(`telegram ${method}: ${body.description ?? res.status}`);
    return body.result;
  };
}

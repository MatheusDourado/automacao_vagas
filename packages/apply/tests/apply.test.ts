import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  assist,
  FinalSubmitRefused,
  guardedClick,
  isFinalSubmit,
  pickAdapter,
} from "../src/index.ts";

const FORM = `<!doctype html><title>Vaga</title><h1>Dev</h1>
<button id=start onclick="document.getElementById('f').hidden=false">Candidatar-se</button>
<form id=f hidden onsubmit="fetch('/submitted',{method:'POST'});return false">
  <label>Nome completo <input name=n></label>
  <label>E-mail <input name=e type=email></label>
  <label>Telefone <input name=t></label>
  <label>LinkedIn <input name=l></label>
  <label>Currículo <input type=file name=cv></label>
  <label>Por que quer trabalhar aqui? <textarea name=q></textarea></label>
  <button type=submit>Enviar candidatura</button>
</form>`;
const PAGES: Record<string, string> = {
  "/jobs/1": FORM,
  "/plain": "<!doctype html><title>Plain</title><h1>Vaga pública</h1><p>Texto</p>",
  "/wall": "<!doctype html><h1>Entrar</h1><input type=password><button>Login</button>",
  "/danger": "<button onclick=\"fetch('/submitted',{method:'POST'})\">Enviar candidatura</button>",
  // "Continuar" that actually submits: dry-run must never press it.
  "/jobs/2": `<!doctype html><button onclick="document.getElementById('f').hidden=false">Candidatar-se</button>
<form id=f hidden><label>Nome completo <input name=n></label>
<button type=button onclick="fetch('/submitted',{method:'POST'})">Continuar</button></form>`,
};

let server: Server;
let base = "";
let submitted = 0;
let tmp = "";
const candidate = {
  name: "Ana Teste",
  email: "ana@example.com",
  phone: "11999999999",
  linkedin: "https://linkedin.com/in/ana",
};
const run = (path: string, adapter: "gupy" | "generic", label: string) =>
  assist({
    url: base + path,
    candidate,
    cvPath: join(tmp, "cv.pdf"),
    profileDir: join(tmp, `profile-${label}`),
    outDir: join(tmp, "out"),
    label,
    adapter,
    timeoutMs: 40_000,
  });

beforeAll(async () => {
  tmp = mkdtempSync(join(tmpdir(), "apply-"));
  writeFileSync(join(tmp, "cv.pdf"), "%PDF-1.4 fake");
  server = createServer((req, res) => {
    if (req.method === "POST" && req.url === "/submitted") submitted++;
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(PAGES[req.url ?? ""] ?? "");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(() => void server.close());

describe("guard", () => {
  it("recognises final-submit texts and lets start/advance buttons through", () => {
    for (const t of [
      "Enviar candidatura",
      "Finalizar",
      "Concluir candidatura",
      "Submit",
      "Enviar",
      "ENVIAR",
    ])
      expect(isFinalSubmit(t), t).toBe(true);
    for (const t of [
      "Candidatar-se",
      "Continuar",
      "Próximo",
      "Reenviar código",
      "Quero me candidatar",
    ])
      expect(isFinalSubmit(t), t).toBe(false);
  });

  it("refuses to click a final-submit button", async () => {
    const browser = await chromium.launch();
    const page = await browser.newPage();
    await page.goto(`${base}/danger`);
    const before = submitted;
    await expect(guardedClick(page.getByRole("button"))).rejects.toBeInstanceOf(FinalSubmitRefused);
    await page.waitForTimeout(200);
    expect(submitted).toBe(before);
    await browser.close();
  }, 30_000);

  it("only the guard touches click/press/submit in the package sources", () => {
    const dir = new URL("../src/", import.meta.url).pathname;
    for (const f of readdirSync(dir).filter((f) => f !== "guard.ts")) {
      const src = readFileSync(join(dir, f), "utf8");
      expect(src, f).not.toMatch(
        /\.(click|dblclick|press|dispatchEvent|requestSubmit|submit|check|tap)\(/,
      );
    }
  });
});

describe("assistant", () => {
  it("picks adapters by host", () => {
    expect(pickAdapter("https://acme.gupy.io/jobs/1")).toBe("gupy");
    expect(pickAdapter("https://programathor.com.br/jobs/9-x")).toBe("programathor");
    expect(pickAdapter("https://example.com/job")).toBeUndefined();
  });

  it("generic adapter screenshots a local page", async () => {
    const out = await run("/plain", "generic", "generic");
    expect(out.status).toBe("pronto para envio manual");
    expect(out.screenshot && existsSync(out.screenshot)).toBe(true);
  }, 45_000);

  it("gupy adapter fills, uploads, lists questions and stops before submit", async () => {
    const before = submitted;
    const out = await run("/jobs/1", "gupy", "gupy");
    expect(out.status).toBe("pronto para envio manual");
    expect(out.filled).toEqual(["nome", "e-mail", "telefone", "linkedin", "currículo"]);
    expect(out.unanswered).toEqual(["Por que quer trabalhar aqui?"]);
    expect(out.screenshot && existsSync(out.screenshot)).toBe(true);
    expect(submitted).toBe(before);
  }, 60_000);

  it("dry-run never advances with Continuar (it could submit)", async () => {
    const before = submitted;
    const out = await run("/jobs/2", "gupy", "gupy2");
    expect(out.filled).toContain("nome");
    await new Promise((r) => setTimeout(r, 500));
    expect(submitted).toBe(before);
  }, 60_000);

  it("login wall becomes 'precisa de login'", async () => {
    const out = await run("/wall", "gupy", "wall");
    expect(out.status).toBe("precisa de login");
    expect(out.filled).toEqual([]);
  }, 45_000);
});

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { type BrowserContext, chromium, type Page } from "playwright";
import { guardedClick, isFinalSubmit } from "./guard.ts";

export type Candidate = { name: string; email: string; phone: string; linkedin: string };
export type AdapterName = "gupy" | "programathor" | "generic";
export type Outcome = {
  adapter: AdapterName;
  status: "pronto para envio manual" | "precisa de login" | `erro: ${string}`;
  unanswered: string[];
  filled: string[];
  screenshot?: string;
};
export type AssistInput = {
  url: string;
  candidate: Candidate;
  cvPath: string;
  profileDir: string;
  outDir: string;
  /** Output file name without extension. */
  label: string;
  adapter?: AdapterName;
  headed?: boolean;
  /** Whole-run deadline. */
  timeoutMs?: number;
};

// Per-adapter start button; `generic` only opens and photographs the page.
const START: Record<Exclude<AdapterName, "generic">, RegExp> = {
  gupy: /candidat(ar|e)[- ]?se/i,
  programathor: /candidat|quero me inscrever/i,
};

export function pickAdapter(url: string): AdapterName | undefined {
  const host = new URL(url).hostname;
  if (/(^|\.)gupy\.io$/.test(host)) return "gupy";
  if (/(^|\.)programathor\.com\.br$/.test(host)) return "programathor";
  return undefined;
}

const fail = (out: Outcome, status: Outcome["status"]) => {
  out.status = status;
};

const WALL_URL = /(login\.gupy\.io|\/(login|signin|sign_in|sign-in|entrar)(\/|\?|$))/i;
const WALL_TEXT =
  /não sou um robô|not a robot|verify you are human|verificação em duas etapas|código de verificação|two-factor/i;

/** Login wall, captcha or 2FA: never bypassed, only reported. */
async function blocked(page: Page) {
  if (WALL_URL.test(page.url())) return true;
  if (
    await page
      .locator(
        "input[type=password]:visible, iframe[src*=bframe i]:visible, iframe[src*=challenge i]:visible",
      )
      .count()
  )
    return true;
  return WALL_TEXT.test(
    await page
      .locator("body")
      .innerText({ timeout: 3000 })
      .catch(() => ""),
  );
}

const visible = (loc: ReturnType<Page["locator"]>, ms = 1000) =>
  loc
    .first()
    .waitFor({ state: "visible", timeout: ms })
    .then(() => true)
    .catch(() => false);

async function fillFields(page: Page, c: Candidate, filled: string[]) {
  const fields: [string, RegExp, string][] = [
    ["nome", /^\s*nome( completo)?\s*\*?\s*$/i, c.name],
    ["e-mail", /e-?mail/i, c.email],
    ["telefone", /telefone|celular|whatsapp/i, c.phone],
    ["linkedin", /linkedin/i, c.linkedin],
  ];
  for (const [name, label, value] of fields) {
    if (!value || filled.includes(name)) continue;
    const loc = page.getByLabel(label).or(page.getByPlaceholder(label)).first();
    if (!(await visible(loc))) continue;
    try {
      if ((await loc.inputValue({ timeout: 1000 })) === "")
        await loc.fill(value, { timeout: 3000 });
      filled.push(name);
    } catch {} // not a text input: leave it alone
  }
}

/** Visible empty fields = questions that need human judgement; listed, never answered. */
const emptyFields = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("input, textarea, select")]
      .filter((el) => {
        const e = el as HTMLInputElement;
        return (
          !["hidden", "file", "submit", "button", "checkbox", "radio"].includes(e.type) &&
          e.offsetParent !== null &&
          e.value.trim() === ""
        );
      })
      .map((el) => {
        const e = el as HTMLInputElement;
        return (
          e.labels?.[0]?.innerText ||
          e.getAttribute("aria-label") ||
          e.placeholder ||
          e.name ||
          "campo sem rótulo"
        ).trim();
      }),
  );

async function flow(
  cur: { page: Page },
  context: BrowserContext,
  i: AssistInput,
  adapter: AdapterName,
  out: Outcome,
) {
  let page = cur.page;
  await page.goto(i.url, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("load", { timeout: 8000 }).catch(() => {});
  if (await blocked(page)) return fail(out, "precisa de login");
  if (adapter === "generic") return;

  const start = page
    .getByRole("button", { name: START[adapter] })
    .or(page.getByRole("link", { name: START[adapter] }));
  if (!(await visible(start, 4000))) return fail(out, "erro: botão de candidatura não encontrado");
  await guardedClick(start.first());
  await page.waitForTimeout(1500);
  page = cur.page = context.pages().at(-1) ?? page;
  if (await blocked(page)) return fail(out, "precisa de login");

  let uploaded = false;
  // Dry-run: fill only the first step. A "Continuar" that actually submits would become a real
  // application, so advancing is never automatic while ORCA_DRY_RUN is on.
  const maxSteps = process.env.ORCA_DRY_RUN === "0" ? 4 : 1;
  for (let step = 0; step < maxSteps; step++) {
    await fillFields(page, i.candidate, out.filled);
    const file = page.locator("input[type=file]").first();
    if (i.cvPath && !uploaded && (await file.count())) {
      await file.setInputFiles(i.cvPath);
      uploaded = true;
      out.filled.push("currículo");
    }
    // A visible final-submit button means last step: stop here, never advance past it.
    const buttons = await page
      .locator("button, input[type=submit], [role=button]")
      .evaluateAll((els) =>
        els.map((el) => (el as HTMLElement).textContent || (el as HTMLInputElement).value || ""),
      );
    const next = page
      .getByRole("button", { name: /^(continuar|próximo|avançar|prosseguir)$/i })
      .first();
    if (step + 1 >= maxSteps || buttons.some(isFinalSubmit) || !(await visible(next))) break;
    await guardedClick(next);
    await page.waitForTimeout(1200);
    if (await blocked(page)) return fail(out, "precisa de login");
  }
  out.unanswered = [...new Set(await emptyFields(page))];
}

/** Opens the job, fills the candidate fields, attaches the CV and stops before the final submit. */
export async function assist(i: AssistInput): Promise<Outcome> {
  const adapter = i.adapter ?? pickAdapter(i.url) ?? "generic";
  const out: Outcome = { adapter, status: "pronto para envio manual", unanswered: [], filled: [] };
  mkdirSync(i.outDir, { recursive: true });
  const context = await chromium.launchPersistentContext(i.profileDir, {
    headless: !i.headed,
    viewport: { width: 1280, height: 900 },
  });
  const page = context.pages()[0] ?? (await context.newPage());
  page.setDefaultTimeout(8000);
  const cur = { page };
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      flow(cur, context, i, adapter, out),
      new Promise<never>((_, rej) => {
        timer = setTimeout(() => rej(new Error("tempo esgotado")), i.timeoutMs ?? 120_000);
      }),
    ]);
  } catch (error) {
    const msg = (error as Error).message.split("\n")[0] ?? "";
    // Playwright timeouts are what a logged-out session or a covering overlay look like to the user.
    out.status = /Timeout/i.test(msg)
      ? "erro: não consegui avançar na página (login pendente ou tela coberta)"
      : `erro: ${msg.slice(0, 160)}`;
  } finally {
    clearTimeout(timer);
    const path = join(i.outDir, `${i.label}.png`);
    await cur.page.screenshot({ path, fullPage: true }).then(
      () => (out.screenshot = path),
      () => {},
    );
    await context.close().catch(() => {});
  }
  return out;
}

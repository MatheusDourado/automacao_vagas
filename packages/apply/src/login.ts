import { chromium } from "playwright";

/** One-time manual login: headed Chromium on the persistent profile; resolves when the user closes it. */
export async function openLogin(profileDir: string) {
  const context = await chromium.launchPersistentContext(profileDir, {
    headless: false,
    viewport: null,
  });
  const first = context.pages()[0] ?? (await context.newPage());
  await first.goto("https://login.gupy.io/candidates/signin");
  await (await context.newPage()).goto("https://programathor.com.br/");
  await new Promise<void>((done) => context.on("close", () => done()));
}

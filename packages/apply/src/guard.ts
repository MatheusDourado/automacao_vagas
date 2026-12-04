import type { Locator } from "playwright";

/** Texts that submit an application. The assistant must never click them (ADR 0008). */
const FINAL = /(?<![\p{L}])(enviar|finalizar|concluir|submit|send)(?![\p{L}])/iu;

export const isFinalSubmit = (text: string) => FINAL.test(text);

export class FinalSubmitRefused extends Error {
  constructor(text: string) {
    super(`clique final recusado: "${text.slice(0, 60)}"`);
  }
}

/** The only click in the package: reads every label of the element and refuses final-submit ones. */
export async function guardedClick(locator: Locator, timeout = 5000) {
  const text = await locator.evaluate(
    (el) =>
      [
        (el as HTMLElement).textContent,
        (el as HTMLInputElement).value,
        el.getAttribute("aria-label"),
        el.getAttribute("title"),
      ]
        .filter(Boolean)
        .join(" "),
    undefined,
    { timeout },
  );
  if (isFinalSubmit(text)) throw new FinalSubmitRefused(text);
  await locator.click({ timeout });
}

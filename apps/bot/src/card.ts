import { criterionLabel, type JobFacts } from "@careerops/contracts";

export const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const e = (s: string, n = 120) => escapeHtml(clip(s, n));
const num = (n: number) => n.toFixed(2).replace(".", ",");
const bar = (v: number) => {
  const filled = Math.round(Math.max(0, Math.min(1, v)) * 5);
  return "▰".repeat(filled) + "▱".repeat(5 - filled);
};

const MODE = { remote: "Remoto", hybrid: "Híbrido", onsite: "Presencial" } as const;
const LEVEL = { junior: "Júnior", pleno: "Pleno", senior: "Sênior", lead: "Líder", staff: "Staff" } as const;
const LANG: Record<string, string> = { en: "inglês", pt: "português" };

export type CardInput = {
  company: string;
  title: string;
  url: string;
  sourceId: string;
  facts?: JobFacts | null | undefined;
  score: number;
  cutoff?: number | undefined;
  passes?: boolean | undefined;
  criteria: { name: string; value: number }[];
  gaps: string[];
  ats?: { coverage: number; lang: string; languageOk: boolean } | undefined;
  email: { subject: string; body: string };
  generator?: { provider?: string; fallback?: boolean } | undefined;
};

/** Telegram HTML card; every dynamic string is escaped and the whole text stays within `max` chars. */
export function renderCard(c: CardInput, max = 4096): string {
  const f = c.facts ?? {};
  const where = [f.workMode && MODE[f.workMode], f.location].filter(Boolean).join(" – ");
  const meta = [
    where && `📍 ${e(where)}`,
    f.seniority && f.seniority !== "unknown" && `💼 ${LEVEL[f.seniority]}`,
    f.salaryMax && `💰 até ${e(f.salaryMax.currency, 8)} ${f.salaryMax.amount.toLocaleString("pt-BR")}/${f.salaryMax.period === "year" ? "ano" : "mês"}`,
    `🌐 ${e(c.sourceId, 40)}`,
  ].filter(Boolean);
  const ok = c.passes ?? (c.cutoff === undefined || c.score >= c.cutoff);
  const cut = c.cutoff === undefined ? "" : ` (${num(c.cutoff)})`;
  const head = [
    `🏢 <b>${e(c.company, 80)}</b> · <b>${e(c.title, 120)}</b>`,
    meta.join(" · "),
    `⭐ <b>Score ${num(c.score)}</b> ${ok ? `✅ acima do corte${cut}` : `⚠️ abaixo do corte${cut}`}`,
    "",
    "📊 <b>Critérios</b>",
    ...c.criteria.map((k) => `<code>${bar(k.value)}</code> ${num(k.value)} ${escapeHtml(criterionLabel(k.name))}`),
    "",
    `⚠️ <b>Lacunas:</b> ${c.gaps.length ? c.gaps.slice(0, 5).map((g) => e(criterionLabel(g), 60)).join(", ") : "nenhuma"}`,
    ...(c.ats
      ? [`🧾 <b>ATS:</b> ${Math.round(c.ats.coverage * 100)}% palavras-chave · idioma do CV: ${LANG[c.ats.lang] ?? e(c.ats.lang, 10)} ${c.ats.languageOk ? "✓" : "✗"}`]
      : []),
    "",
    `✉️ <b>${e(c.email.subject, 200)}</b>`,
  ].join("\n");
  const by = c.generator?.provider ? `\n🤖 gerado por ${c.generator.provider === "codex" ? "Codex" : c.generator.fallback ? "Claude (fallback)" : "Claude"}` : "";
  const tail = `${by}\n\n🔗 <a href="${escapeHtml(c.url)}">Abrir vaga</a>`;
  const wrap = (b: string) => `${head}\n<blockquote expandable>${b}</blockquote>${tail}`;
  // Truncate the raw body (not the escaped one) so entities are never cut in half.
  const full = c.email.body;
  const at = (n: number) => escapeHtml(n < full.length ? `${full.slice(0, n)}…` : full);
  let n = full.length;
  while (n > 0 && wrap(at(n)).length > max) n = Math.floor(n * 0.9);
  return wrap(at(n));
}

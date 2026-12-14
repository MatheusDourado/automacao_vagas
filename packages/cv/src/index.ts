import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { MasterProfile } from "@careerops/contracts";
import { has, KNOWN_TERMS, normalize } from "@careerops/scoring";
import type { Lang, TailoredCv } from "@careerops/writer";

const TEMPLATE = fileURLToPath(new URL("../templates/cv.typ", import.meta.url));
const BIN = { typst: "/opt/homebrew/bin/typst", pdftotext: "/opt/homebrew/bin/pdftotext" };

export const LABELS = {
  pt: {
    summary: "Resumo",
    experience: "Experiência",
    skills: "Competências",
    education: "Formação",
    present: "atual",
  },
  en: {
    summary: "Summary",
    experience: "Experience",
    skills: "Skills",
    education: "Education",
    present: "present",
  },
} as const;

const ROLES: Record<string, string> = {
  desenvolvedor: "Developer",
  analista: "Analyst",
  "engenheiro de software": "Software Engineer",
};
const LEVELS: Record<string, string> = { senior: "Senior", pleno: "Mid-level", junior: "Junior" };
const QUALIFIERS = /^(full stack|mobile|front-?end|back-?end|node|web)$/i;

/** Deterministic fallback for common Brazilian titles; anything it does not fully understand stays as-is. */
export function translateTitle(title: string): string {
  let rest = normalize(title);
  const level = Object.keys(LEVELS).find((l) => new RegExp(`\\b${l}\\b`).test(rest));
  if (level)
    rest = rest
      .replace(new RegExp(`\\b${level}\\b`), "")
      .replace(/\s+/g, " ")
      .trim();
  const m = rest.match(
    /^(desenvolvedor|analista|engenheiro de software)((?: e (?:desenvolvedor|analista))?)\s*(.*)$/,
  );
  const [, role, second, qual] = m ?? [];
  if (!role || (qual && !QUALIFIERS.test(qual))) return title;
  const roles = [role, ...(second ? [second.slice(3)] : [])].map((r) => ROLES[r]).join(" and ");
  const q = qual ? title.match(new RegExp(qual.replace("-", "-?"), "i"))?.[0] : "";
  return [level && LEVELS[level], q, roles].filter(Boolean).join(" ");
}

const pick = (lang: Lang, pt: string, en: string | undefined, fallback?: (s: string) => string) =>
  lang === "en" ? (en ?? fallback?.(pt) ?? pt) : pt;

export type RenderResult = { pdfPath: string; jsonPath: string; sha256: string };

export function renderCv(
  profile: MasterProfile,
  tailored: TailoredCv,
  outDir: string,
  lang: Lang = "pt",
): RenderResult {
  mkdirSync(outDir, { recursive: true });
  const { person } = profile;
  const labels = LABELS[lang];
  const mmaaaa = (m: string | null) => (m ? `${m.slice(5)}/${m.slice(0, 4)}` : labels.present);
  const data = {
    lang,
    labels,
    person,
    contacts: [person.email, person.phone, person.location, ...Object.values(person.links)].filter(
      Boolean,
    ),
    summary: tailored.summary,
    experiences: tailored.experiences.flatMap((te) => {
      const e = profile.experiences.find((x) => x.id === te.experienceId);
      if (!e) throw new Error(`experienceId desconhecido: ${te.experienceId}`);
      return [
        {
          title: pick(lang, e.title, e.titleEn, translateTitle),
          company: pick(lang, e.company, e.companyEn),
          start: mmaaaa(e.start),
          end: mmaaaa(e.end),
          bullets: te.bullets.map((b) => b.text),
        },
      ];
    }),
    skills: tailored.skills,
    education: profile.education.map((e) => ({
      degree: pick(lang, e.degree, e.degreeEn),
      institution: pick(lang, e.institution, e.institutionEn),
      start: mmaaaa(e.start),
      end: mmaaaa(e.end),
    })),
  };
  const jsonPath = join(outDir, "cv.json");
  const pdfPath = join(outDir, "cv.pdf");
  writeFileSync(jsonPath, JSON.stringify(data, null, 2));
  // --root / lets Typst read the absolute data path
  execFileSync(
    BIN.typst,
    ["compile", "--root", "/", "--input", `data=${jsonPath}`, TEMPLATE, pdfPath],
    { stdio: "pipe" },
  );
  return {
    pdfPath,
    jsonPath,
    sha256: createHash("sha256").update(readFileSync(pdfPath)).digest("hex"),
  };
}

// Whitespace is dropped: line wraps after "/" or "-" turn into spaces in pdftotext output.
const flat = (s: string) => s.normalize("NFKC").replace(/\s+/g, "");

/** Throws unless every bullet appears in order in the PDF text and it has at most 2 pages. */
export function checkPdf(pdfPath: string, tailored: TailoredCv): void {
  const text = execFileSync(BIN.pdftotext, ["-layout", pdfPath, "-"], { encoding: "utf8" });
  const pages = text.split("\f").length - 1; // pdftotext ends every page with a form feed
  if (pages > 2) throw new Error(`PDF com ${pages} páginas (máximo 2)`);
  const body = flat(text);
  let cursor = 0;
  for (const b of tailored.experiences.flatMap((e) => e.bullets)) {
    const at = body.indexOf(flat(b.text), cursor);
    if (at < 0) throw new Error(`bullet ausente ou fora de ordem no PDF: ${b.text.slice(0, 60)}`);
    cursor = at + 1;
  }
}

export const readPdfText = (pdfPath: string) =>
  execFileSync(BIN.pdftotext, ["-layout", pdfPath, "-"], { encoding: "utf8" });

export type AtsReport = {
  lang: Lang;
  headingsMissing: string[];
  coverage: number;
  missingTerms: string[];
  languageOk: boolean;
  languageIssues: string[];
};

const STOPWORDS = {
  pt: new Set([
    "de",
    "para",
    "com",
    "que",
    "uma",
    "em",
    "os",
    "das",
    "dos",
    "não",
    "por",
    "como",
    "mais",
  ]),
  en: new Set(["the", "and", "with", "for", "of", "to", "in", "on", "from", "by", "that", "using"]),
};
const words = (s: string) =>
  normalize(s)
    .split(/[^a-z]+/)
    .filter(Boolean);

/** ATS checks on the rendered PDF text: headings, keyword coverage vs the job, one language only. */
export function atsReport(
  pdfText: string,
  jobText: string,
  tailored: TailoredCv,
  lang: Lang,
): AtsReport {
  const other: Lang = lang === "en" ? "pt" : "en";
  const pdf = normalize(pdfText);
  const label = (l: Lang) => Object.values(LABELS[l]).filter((x) => x !== LABELS[l].present);
  const headingsMissing = label(lang).filter((h) => !pdf.includes(normalize(h)));
  const languageIssues = label(other)
    .filter(
      (h) =>
        !label(lang).some((x) => normalize(x) === normalize(h)) &&
        words(pdfText).includes(normalize(h)),
    )
    .map((h) => `rótulo em outro idioma: ${h}`);
  // Generated text only: profile-sourced names legitimately carry the other language.
  const generated = words(
    [tailored.summary, ...tailored.experiences.flatMap((e) => e.bullets.map((b) => b.text))].join(
      " ",
    ),
  );
  const count = (l: Lang) => generated.filter((w) => STOPWORDS[l].has(w)).length;
  const [mine, theirs] = [count(lang), count(other)];
  if (theirs >= 3 && theirs > mine * 0.4)
    languageIssues.push(`texto misturado: ${theirs} palavras de ${other} vs ${mine} de ${lang}`);
  const job = normalize(jobText);
  const terms = KNOWN_TERMS.filter((t) => has(job, t));
  // Header (name/contacts) excluded: "Valparaíso de Goiás/GO" must not satisfy "go".
  const start = pdf.indexOf(normalize(LABELS[lang].summary));
  const body = start >= 0 ? pdf.slice(start) : pdf;
  const missingTerms = terms.filter((t) => !has(body, t));
  return {
    lang,
    headingsMissing,
    coverage: terms.length
      ? Math.round(((terms.length - missingTerms.length) / terms.length) * 100) / 100
      : 1,
    missingTerms,
    languageOk: languageIssues.length === 0,
    languageIssues,
  };
}

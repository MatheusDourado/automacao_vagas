import { readFileSync } from "node:fs";
import { evidenceIndex, type JobFacts, type MasterProfile } from "@careerops/contracts";
import { z } from "zod";
import { normalize, type Preferences } from "./filters.ts";

const weight = z.number().min(0).max(1);
export const scoringConfigSchema = z.strictObject({
  weights: z.strictObject({
    required: weight,
    stack: weight,
    seniority: weight,
    domain: weight,
    niceToHave: weight,
    preferences: weight,
  }),
  cutoff: weight,
  // Title must name one of these roles; otherwise the job is blocked (tech overlap alone lets designers/BI through).
  roles: z.array(z.string().min(1)).default([]),
});
export type ScoringConfig = z.infer<typeof scoringConfigSchema>;

export const DEFAULT_SCORING_CONFIG: ScoringConfig = scoringConfigSchema.parse(
  JSON.parse(readFileSync(new URL("../../../config/scoring.json", import.meta.url), "utf8")),
);

export type Criterion = {
  name: keyof ScoringConfig["weights"];
  weight: number;
  value: number;
  justification: string;
  evidenceIds: string[];
};
export type FitAssessment = {
  score: number;
  criteria: Criterion[];
  blocking: string[];
  passes: boolean;
};

// Extra tech vocabulary so job terms the profile lacks still count as unmet requirements.
export const KNOWN_TERMS = [
  "typescript",
  "javascript",
  "node",
  "react",
  "vue",
  "angular",
  "next.js",
  "java",
  "kotlin",
  "scala",
  "go",
  "golang",
  "rust",
  "python",
  "django",
  "flask",
  "ruby",
  "rails",
  "php",
  "laravel",
  "c#",
  ".net",
  "c++",
  "swift",
  "spring",
  "sql",
  "postgres",
  "postgresql",
  "mysql",
  "mongodb",
  "redis",
  "kafka",
  "graphql",
  "docker",
  "kubernetes",
  "aws",
  "gcp",
  "azure",
  "terraform",
  "android",
  "ios",
  "flutter",
  "react native",
]; // shortcut: static list, replace by extracted requirements when facts carry them.

const STOP = new Set([
  "sobre",
  "ser",
  "para",
  "com",
  "that",
  "with",
  "will",
  "have",
  "your",
  "team",
  "work",
  "experience",
  "about",
  "from",
  "this",
  "their",
]);
// A single recognised term is weak evidence of a technical match; coverage saturates only from 2 terms.
const MIN_TERMS = 2;
const LEVEL = { junior: 0, pleno: 1, senior: 2, lead: 3, staff: 4 } as const;
const round = (n: number) => Math.round(n * 1000) / 1000;
const clip = (s: string) => (s.length > 200 ? `${s.slice(0, 197)}...` : s);
export const has = (text: string, term: string) =>
  new RegExp(
    `(?<![a-z0-9+#.])${normalize(term).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9+#])`,
  ).test(text);

/** Deterministic fit rubric (RFC 5.2). `job` adds the posting text, which JobFacts does not carry. */
export function assessFit(
  facts: JobFacts,
  profile: MasterProfile,
  prefs: Preferences,
  job?: { title: string; description: string },
  config: ScoringConfig = DEFAULT_SCORING_CONFIG,
): FitAssessment {
  const jobText = normalize(
    `${job?.title ?? ""} ${job?.description ?? ""} ${facts.mainStack ?? ""}`,
  );
  const evidence = evidenceIndex(profile);
  const skills = new Map(Object.entries(profile.skills).map(([k, v]) => [normalize(k), v]));

  // Evidence that mentions a term: stacks of experiences/projects, achievement and project text.
  const cite = (term: string) => {
    const ids: string[] = [];
    for (const e of profile.experiences) {
      if (e.stack.some((s) => normalize(s) === normalize(term))) ids.push(e.id);
      for (const a of e.achievements) if (has(normalize(a.text), term)) ids.push(a.id);
    }
    for (const p of profile.projects) {
      if (p.stack.some((s) => normalize(s) === normalize(term)) || has(normalize(p.text), term))
        ids.push(p.id);
    }
    return [...new Set(ids)].filter((id) => evidence.has(id));
  };

  const vocabulary = new Set(
    [...KNOWN_TERMS, ...prefs.acceptedStacks, ...Object.keys(profile.skills)].map(normalize),
  );
  const mainTerm = facts.mainStack ? normalize(facts.mainStack) : undefined;
  const terms = [...vocabulary, ...(mainTerm ? [mainTerm] : [])].filter(
    (t, i, all) => all.indexOf(t) === i && has(jobText, t),
  );
  const met = terms.filter((t) => skills.has(t) || cite(t).length > 0);
  const missing = terms.filter((t) => !met.includes(t));

  const c = (
    name: Criterion["name"],
    value: number,
    justification: string,
    ids: string[] = [],
  ): Criterion => ({
    name,
    weight: config.weights[name],
    value: round(value),
    justification: clip(justification),
    evidenceIds: [...new Set(ids)],
  });

  const required = terms.length
    ? c(
        "required",
        met.length / Math.max(terms.length, MIN_TERMS),
        `Atende ${met.length} de ${terms.length} tecnologias da vaga${missing.length ? `; faltam: ${missing.join(", ")}` : ""}.`,
        met.flatMap(cite),
      )
    : c("required", 0, "Nenhuma tecnologia reconhecida na vaga; sem evidência, não atendido.");

  const yearsOf = (t: string) => Math.min(skills.get(t)?.years ?? 0, 5) / 5;
  const stack = terms.length
    ? c(
        "stack",
        terms.reduce((sum, t) => sum + yearsOf(t), 0) / Math.max(terms.length, MIN_TERMS),
        `Sobreposição ponderada por anos de uso (teto de 5 anos) em ${terms.length} tecnologias.`,
        met.flatMap(cite),
      )
    : c("stack", 0, "Nenhuma tecnologia reconhecida na vaga; sem sobreposição.");

  const level = facts.seniority && facts.seniority !== "unknown" ? facts.seniority : undefined;
  const seniority = !level
    ? c("seniority", 0.5, "Senioridade da vaga desconhecida; avaliação neutra.")
    : (prefs.acceptedSeniorities as readonly string[]).includes(level)
      ? c("seniority", 1, `Senioridade ${level} está entre as aceitas.`)
      : c(
          "seniority",
          Math.abs(LEVEL[level] - Math.max(...prefs.acceptedSeniorities.map((s) => LEVEL[s]))) === 1
            ? 0.4
            : 0,
          `Senioridade ${level} fora das aceitas (${prefs.acceptedSeniorities.join(", ")}).`,
        );

  // Domain: share of the posting's distinctive words found in the profile's own text, 30% = full marks.
  const profileText = normalize([...evidence.values()].map((e) => e.text).join(" "));
  const words = [...new Set(jobText.match(/[a-z]{6,}/g) ?? [])].filter((w) => !STOP.has(w));
  const shared = words.filter((w) => profileText.includes(w));
  const domain = words.length
    ? c(
        "domain",
        Math.min(1, shared.length / words.length / 0.3),
        `${shared.length} de ${words.length} termos da vaga aparecem no histórico do perfil.`,
        [...evidence.values()]
          .filter((e) => shared.some((w) => normalize(e.text).includes(w)))
          .map((e) => e.id)
          .slice(0, 3),
      )
    : c("domain", 0.5, "Sem texto da vaga para comparar domínio; avaliação neutra.");

  const niceToHave = c(
    "niceToHave",
    0.5,
    "A vaga não informa requisitos desejáveis; avaliação neutra.",
  );

  const floor = prefs.salaryFloor;
  const modeOk = !facts.workMode
    ? 0.5
    : facts.workMode === "remote"
      ? Number(prefs.workModes.remote)
      : Number(
          (facts.workMode === "hybrid"
            ? prefs.workModes.hybridLocations
            : prefs.workModes.onsiteLocations
          ).some((l) => facts.location && normalize(facts.location).includes(normalize(l))),
        );
  const salary = facts.salaryMax;
  const salaryOk =
    salary && normalize(salary.currency) === normalize(floor.currency)
      ? Number(
          (salary.period === "year" ? salary.amount / 12 : salary.amount) >=
            (floor.period === "year"
              ? floor.pj[facts.workMode ?? "remote"] / 12
              : floor.pj[facts.workMode ?? "remote"]),
        )
      : 0.5;
  const preferences = c(
    "preferences",
    (modeOk + salaryOk) / 2,
    `Modalidade ${facts.workMode ?? "desconhecida"}: ${modeOk === 1 ? "compatível" : modeOk === 0 ? "incompatível" : "neutra"}; salário: ${salaryOk === 1 ? "acima do piso" : salaryOk === 0 ? "abaixo do piso" : "não informado"}.`,
  );

  const criteria = [required, stack, seniority, domain, niceToHave, preferences];
  const score = round(criteria.reduce((sum, k) => sum + k.weight * k.value, 0));
  const blocking: string[] = [];
  const title = normalize(job?.title ?? "");
  if (job && config.roles.length > 0 && !config.roles.some((r) => has(title, r))) {
    blocking.push("cargo fora das funções-alvo");
  }
  // Entry-level titles are out of scope even when the facts lack a seniority label.
  if (
    job &&
    /\b(j[uú]nior|jr\.?|est[aá]gi[oá]ri[oa]|est[aá]gio|trainee|aprendiz|intern(ship)?)\b/i.test(
      job.title,
    )
  ) {
    blocking.push("cargo de entrada");
  }
  return { score, criteria, blocking, passes: score >= config.cutoff && blocking.length === 0 };
}

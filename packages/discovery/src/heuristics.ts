import type { JobFacts } from "@careerops/contracts";

type Seniority = Exclude<NonNullable<JobFacts["seniority"]>, "unknown">;
type WorkMode = NonNullable<JobFacts["workMode"]>;

// Conservative by design: an unset fact never eliminates a job, a wrong one might.
const fold = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;|&#39;/g, "'")
    .replace(/<\/(p|li|div|h\d)>|<br\s*\/?>|\n+/gi, " . ") // block/line breaks end a sentence
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Ordered lowest to highest: several matches take the highest.
const SENIORITY_TOKENS: Array<[Seniority, RegExp]> = [
  [
    "pleno",
    /\b(pleno|mid[- ]?level|mid(?![- ]?(market|size|stack|atlantic|west|east|funnel))|ii)\b/,
  ],
  ["senior", /\b(senior|sr\.?|iii)(?![\w-])/],
  ["lead", /\b(lead(?!\s+gen)|lider|tech lead)\b/],
  ["staff", /\b(staff|principal)\b/],
];
const rank = (word: string) => SENIORITY_TOKENS.findIndex(([, re]) => re.test(word));
const LEVEL = String.raw`pleno|mid[- ]?level|senior|sr\.?|lead|lider|staff|principal|iii|ii`;
const RANGE = new RegExp(
  String.raw`\b(${LEVEL})(?:\s*(?:/|\||–|\bor\b|\bou\b|\bo\b)\s*|\s+-\s+)(${LEVEL})(?![\w-])`,
  "g",
);

// Managers/directors are a different ladder; the enum cannot represent them.
// Product/program/project managers are individual-contributor ladders with levels.
const MANAGEMENT =
  /\b((?<!(product|program|project) )(manager|gerente)|director|diretor|head of|vp|vice president)\b/;

/** Seniority stated in a job title. The company name is removed first so it cannot match. */
export function inferSeniority(title: string, company?: string): Seniority | undefined {
  let t = fold(title);
  if (company && fold(company).length > 2)
    t = t.replace(new RegExp(escapeRe(fold(company)), "g"), " ");
  if (MANAGEMENT.test(t)) return undefined;
  // "Senior / Staff", "Senior or Staff": the role accepts either level; take the lowest (permissive).
  t = t.replace(RANGE, (_m, a: string, b: string) => {
    const [lo] = [a, b].sort((x, y) => rank(x) - rank(y));
    return ` ${lo} `;
  });
  // Adjacent words ("Senior Staff") name one level of the higher ladder; otherwise the highest wins.
  return SENIORITY_TOKENS.filter(([, re]) => re.test(t))
    .map(([level]) => level)
    .pop();
}

// Bare tokens: only for short, structured text (location and title).
const SHORT: Array<[WorkMode, RegExp]> = [
  [
    "remote",
    /#li-remote|\b(remote(?!\s+(sensing|control|access|desktop|monitoring))|remoto|remota|anywhere)\b/,
  ],
  ["hybrid", /#li-hybrid|\bh[iy]brid[oa]?\b(?!\s+(cloud|app|mobile))|\bsemi[- ]?presencial\b/],
  ["onsite", /#li-onsite|\b(on[- ]?site|in[- ]office)\b|(?<!semi[- ]?)\bpresencial\b/],
];
// Phrases: the description also talks about benefits, culture and products ("hybrid cloud").
const LONG: Array<[WorkMode, RegExp]> = [
  [
    "remote",
    /#li-remote|\b(fully remote|100% remote|all-remote|remote-first|remote (position|role|job|company)|work from anywhere|totalmente remot[oa])\b/,
  ],
  [
    "hybrid",
    /#li-hybrid|\b(hybrid (work|model|schedule|role|position|setup)|modelo h[iy]brido|modalidad h[iy]brida|modalidade h[iy]brida|semi[- ]?presencial)\b/,
  ],
  [
    "onsite",
    /#li-onsite|\b(on-?site (position|role|only)|in-office (position|role)|atuar de forma presencial|trabajo presencial|(trabalho|regime|modelo) (\w+ ){0,2}(?<!semi[- ]?)presencial)\b/,
  ],
];

// Bare "no" is the Portuguese "in the" ("no modelo híbrido"): only "no longer/more/es/hay" negates.
const NEGATION =
  /\b(?:(?:not|nao|sem|without|never|nunca)\b|non[- ]?|\w+n['’]t\b|no(?= (?:longer|more|es|hay)\b))/;

/** Negated: a negator inside the phrase or within three words before it, in the same sentence. */
function negated(text: string, start: number, phrase: string): boolean {
  const before =
    text
      .slice(0, start)
      .split(/[.;!?]/)
      .pop()
      ?.split(" ")
      .slice(-4)
      .join(" ") ?? "";
  return NEGATION.test(`${before} ${phrase}`);
}

const modes = (text: string, table: typeof SHORT, guard = false): WorkMode[] =>
  table
    .filter(([, re]) =>
      [...text.matchAll(new RegExp(re.source, "g"))].some(
        (m) => !guard || !negated(text, m.index, m[0]),
      ),
    )
    .map(([mode]) => mode);

/**
 * Work mode from location/title first; the description is only consulted when they say
 * nothing. Conflicting evidence at the same level leaves the fact unset.
 */
export function inferWorkMode(input: {
  location?: string | undefined;
  title?: string | undefined;
  description?: string | undefined;
}): WorkMode | undefined {
  const strong = modes(fold(`${input.location ?? ""} | ${input.title ?? ""}`), SHORT);
  if (strong.length > 0) return strong.length === 1 ? strong[0] : undefined;
  const weak = modes(fold(input.description ?? ""), LONG, true);
  return weak.length === 1 ? weak[0] : undefined;
}

export function inferFacts(input: {
  title?: string | undefined;
  company?: string | undefined;
  location?: string | undefined;
  description?: string | undefined;
}): { seniority?: Seniority; workMode?: WorkMode } {
  const seniority = input.title ? inferSeniority(input.title, input.company) : undefined;
  const workMode = inferWorkMode(input);
  return {
    ...(seniority ? { seniority } : {}),
    ...(workMode ? { workMode } : {}),
  };
}

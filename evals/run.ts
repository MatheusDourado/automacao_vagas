// Evals da triagem deterministica (v0.1): conectores + filtros eliminatorios sobre vagas reais congeladas.
// Offline: o fetch dos conectores e injetado com os fixtures. Uso: pnpm evals (sai com 1 se algum limite falhar).
import { readFileSync } from "node:fs";
import type { DiscoveredJob } from "../packages/discovery/src/index.ts";
import { fetchAshby, fetchGreenhouse, fetchLever } from "../packages/discovery/src/index.ts";
import { evaluateFilters, normalize, preferencesSchema } from "../packages/scoring/src/index.ts";

const FETCHERS = { greenhouse: fetchGreenhouse, lever: fetchLever, ashby: fetchAshby } as const;
const FIELDS = ["workMode", "seniority", "location", "salaryMax", "postedAt"] as const;
type Field = (typeof FIELDS)[number];
type Facts = Partial<Record<Field, unknown>>;
interface Case {
  id: string;
  facts: Facts;
  filter: { pass: boolean; reasons: string[] };
  note?: string;
}

const MIN_SAMPLES = 5;
const MIN_FIELD_ACCURACY = 0.9;
const MIN_DECISION_ACCURACY = 0.9;

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const { now, cases } = read("cases.json") as { now: string; cases: Case[] };
const preferences = preferencesSchema.parse(read("preferences.json"));

// Locais: compara como conjunto de trechos separados por "|", sem acento/caixa.
const places = (v: unknown) => [...new Set(String(v).split("|").map(normalize))].sort().join("|");
const same: Record<Field, (a: unknown, b: unknown) => boolean> = {
  workMode: (a, b) => a === b,
  seniority: (a, b) => a === b,
  location: (a, b) => places(a) === places(b),
  salaryMax: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  postedAt: (a, b) => Date.parse(String(a)) === Date.parse(String(b)),
};
const salaryOrder = (s: unknown) => {
  const o = s as { amount: number; currency: string; period: string } | undefined;
  return o && { amount: o.amount, currency: o.currency, period: o.period };
};

async function discover(id: string): Promise<DiscoveredJob | string> {
  const { connector, company, board, item } = read(`fixtures/${id}.json`) as {
    connector: keyof typeof FETCHERS;
    board: string;
    company: string;
    item: unknown;
  };
  const body = connector === "lever" ? [item] : { jobs: [item] };
  const fakeFetch = async () => Response.json(body);
  const result = await FETCHERS[connector](board, { fetch: fakeFetch as typeof fetch, company });
  return result.accepted[0] ?? `rejeitada: ${result.rejected[0]?.reason}`;
}

const hits = Object.fromEntries(FIELDS.map((f) => [f, { ok: 0, total: 0, labeled: 0 }]));
let decisionOk = 0;
let reasonsOk = 0;
const falseEliminations: string[] = [];
const missedEliminations: string[] = [];
const fieldMisses: string[] = [];
const problems: string[] = [];

for (const c of cases) {
  const found = await discover(c.id);
  const got: Facts = typeof found === "string" ? {} : (found.facts as Facts);
  if (typeof found === "string") problems.push(`${c.id}: ${found}`);
  for (const f of FIELDS) {
    const exp = f === "salaryMax" ? salaryOrder(c.facts[f]) : c.facts[f];
    const act = f === "salaryMax" ? salaryOrder(got[f]) : got[f];
    const ok = exp === undefined || act === undefined ? exp === act : same[f](exp, act);
    const h = hits[f] as { ok: number; total: number; labeled: number };
    h.total += 1;
    h.ok += ok ? 1 : 0;
    h.labeled += exp === undefined ? 0 : 1;
    if (!ok)
      fieldMisses.push(
        `${c.id} ${f}: esperado ${JSON.stringify(exp)} obtido ${JSON.stringify(act)}`,
      );
  }
  const result =
    typeof found === "string"
      ? undefined
      : evaluateFilters(found.job, found.facts, preferences, new Date(now));
  if (result?.status !== "evaluated") {
    problems.push(`${c.id}: filtro nao avaliou (${result?.status ?? "sem vaga"})`);
    continue;
  }
  const codes = result.reasons.map((r) => r.code).sort();
  if (result.pass === c.filter.pass) decisionOk += 1;
  else if (!c.filter.pass)
    missedEliminations.push(`${c.id}: esperado ${c.filter.reasons.join(",")}, passou`);
  // Qualquer motivo produzido fora dos esperados e eliminacao sem prova, mesmo atras de outro motivo valido.
  const extra = codes.filter((code) => !c.filter.reasons.includes(code));
  if (extra.length > 0) falseEliminations.push(`${c.id}: motivo extra ${extra.join(",")}`);
  if (JSON.stringify(codes) === JSON.stringify([...c.filter.reasons].sort())) reasonsOk += 1;
}

let failed = false;
const check = (name: string, ok: boolean, detail: string) => {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}: ${detail}`);
  failed ||= !ok;
};
console.log(`casos: ${cases.length} | piso sintetico em evals/preferences.json | now=${now}\n`);
for (const f of FIELDS) {
  const h = hits[f] as { ok: number; total: number; labeled: number };
  const acc = h.ok / h.total;
  const detail = `${h.ok}/${h.total} = ${acc.toFixed(3)} (rotulados presentes: ${h.labeled})`;
  if (h.labeled < MIN_SAMPLES)
    console.log(`INFO fatos.${f}: ${detail}; < ${MIN_SAMPLES} amostras, sem limite`);
  else check(`fatos.${f} >= ${MIN_FIELD_ACCURACY}`, acc >= MIN_FIELD_ACCURACY, detail);
}
const decision = decisionOk / cases.length;
check(
  `decisao >= ${MIN_DECISION_ACCURACY}`,
  decision >= MIN_DECISION_ACCURACY,
  `${decisionOk}/${cases.length} = ${decision.toFixed(3)}`,
);
check("falsas eliminacoes == 0", falseEliminations.length === 0, String(falseEliminations.length));
check("vagas sem erro de conector/filtro", problems.length === 0, String(problems.length));
console.log(
  `INFO motivos exatos: ${reasonsOk}/${cases.length}; eliminacoes perdidas (permitido pela politica): ${missedEliminations.length}`,
);

const list = (title: string, xs: string[]) =>
  xs.length > 0 && console.log(`\n${title}\n  ${xs.join("\n  ")}`);
list("Falsas eliminacoes:", falseEliminations);
list("Problemas:", problems);
list("Fatos divergentes:", fieldMisses);
list("Eliminacoes perdidas:", missedEliminations);
console.log(failed ? "\nEVALS FAIL" : "\nEVALS PASS");
process.exit(failed ? 1 : 0);

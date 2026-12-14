// Smoke ao vivo: chama cada conector uma vez com fetch real. Não persiste nada; não roda em CI/testes.
// Uso: node scripts/smoke_sources.ts [conector ...]  (sem argumentos: todas as fontes)
import { readFileSync } from "node:fs";
import { setTimeout } from "node:timers/promises";
import {
  fetchAshby,
  fetchGithubIssues,
  fetchGreenhouse,
  fetchHimalayas,
  fetchLever,
  fetchProgramathor,
  fetchRemoteOk,
  fetchWeworkremotely,
  fetchWorkingNomads,
} from "../packages/discovery/src/index.ts";
import { validateSources } from "../packages/ingest/src/index.ts";

const FETCHERS = {
  greenhouse: fetchGreenhouse,
  lever: fetchLever,
  ashby: fetchAshby,
  himalayas: fetchHimalayas,
  remoteok: fetchRemoteOk,
  workingnomads: fetchWorkingNomads,
  programathor: fetchProgramathor,
  weworkremotely: fetchWeworkremotely,
  "github-issues": fetchGithubIssues,
} as const;

const raw = readFileSync(new URL("../config/sources.json", import.meta.url), "utf8");
const only = process.argv.slice(2);
const unknown = only.filter((c) => !(c in FETCHERS));
if (unknown.length > 0) throw new Error(`conector desconhecido: ${unknown.join(", ")}`);
const sources = validateSources(JSON.parse(raw), Object.keys(FETCHERS));
for (const s of sources.filter((x) => only.length === 0 || only.includes(x.connector))) {
  const label = `${s.connector}/${s.board}`.padEnd(28);
  try {
    const r = await FETCHERS[s.connector as keyof typeof FETCHERS](s.board);
    const first = r.rejected[0]?.reason.slice(0, 120) ?? "-";
    // facts vazio = o mapeamento não extraiu nada (ex.: campo renomeado pelo provedor)
    const noFacts = r.accepted.filter((x) => Object.keys(x.facts).length === 0).length;
    console.log(
      `${label} ok    accepted=${r.accepted.length} rejected=${r.rejected.length} no_facts=${noFacts} first_rejection=${first}`,
    );
    if (r.rejected.length > 0 || noFacts > 0) process.exitCode = 1;
  } catch (e) {
    console.log(`${label} ERROR ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  }
  await setTimeout(1000); // pausa entre chamadas para não sobrecarregar os provedores
}

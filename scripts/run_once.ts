// Execução única: busca as fontes de config/sources.json (GET público), persiste e filtra no SQLite local.
// Sem e-mail/Telegram. Uso: node scripts/run_once.ts [--db <caminho>] [--preferences <caminho>]
import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { openDatabase } from "../packages/db/src/index.ts";
import {
  fetchAshby,
  fetchGreenhouse,
  fetchHimalayas,
  fetchLever,
  fetchProgramathor,
  fetchRemoteOk,
  fetchWeworkremotely,
  fetchWorkingNomads,
} from "../packages/discovery/src/index.ts";
import { type Fetcher, runOnce, validateSources } from "../packages/ingest/src/index.ts";
import { DEFAULT_PREFERENCES_PATH, loadPreferences } from "../packages/profile/src/index.ts";

const flag = (name: string) => {
  const i = process.argv.indexOf(name);
  if (i < 0) return undefined;
  const v = process.argv[i + 1];
  if (!v || v.startsWith("--")) throw new Error(`${name} exige um valor`);
  return v;
};
const dbPath =
  flag("--db") ?? fileURLToPath(new URL("../.local/careerops.sqlite", import.meta.url));

// pausa entre fontes para não sobrecarregar os provedores
const polite =
  (f: Fetcher): Fetcher =>
  async (board, options) => {
    await setTimeout(1000);
    return f(board, options);
  };
const fetchers = {
  greenhouse: polite(fetchGreenhouse),
  lever: polite(fetchLever),
  ashby: polite(fetchAshby),
  himalayas: polite(fetchHimalayas),
  remoteok: polite(fetchRemoteOk),
  workingnomads: polite(fetchWorkingNomads),
  programathor: polite(fetchProgramathor),
  weworkremotely: polite(fetchWeworkremotely),
};

const raw = readFileSync(new URL("../config/sources.json", import.meta.url), "utf8");
const sources = validateSources(JSON.parse(raw), Object.keys(fetchers));
const preferences = loadPreferences(flag("--preferences") ?? DEFAULT_PREFERENCES_PATH);
mkdirSync(dirname(dbPath), { recursive: true });
const db = openDatabase(dbPath);
try {
  const result = await runOnce({ sources, fetchers, db, preferences, now: new Date() });
  // só contagens; nunca imprime preferências
  console.table(
    result.sources.map(({ error, ...r }) => ({ ...r, error: error?.slice(0, 80) ?? "" })),
  );
  console.log("totais", result.totals);
  if (result.totals.errors > 0) process.exitCode = 1;
} finally {
  db.$client.close();
}

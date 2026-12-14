// Execução única: busca as fontes de config/sources.json (GET público), persiste e filtra no SQLite local.
// Sem e-mail/Telegram. Uso: node scripts/run_once.ts [--db <caminho>] [--preferences <caminho>] [--only a,b]
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openDatabase } from "../packages/db/src/index.ts";
import { DEFAULT_PREFERENCES_PATH, loadPreferences } from "../packages/profile/src/index.ts";
import { ingestAll } from "./lib/cycle.ts";

const flag = (name: string) => {
  const i = process.argv.indexOf(name);
  if (i < 0) return undefined;
  const v = process.argv[i + 1];
  if (!v || v.startsWith("--")) throw new Error(`${name} exige um valor`);
  return v;
};
const dbPath =
  flag("--db") ?? fileURLToPath(new URL("../.local/careerops.sqlite", import.meta.url));

const preferences = loadPreferences(flag("--preferences") ?? DEFAULT_PREFERENCES_PATH);
mkdirSync(dirname(dbPath), { recursive: true });
const db = openDatabase(dbPath);
try {
  const result = await ingestAll(db, preferences, flag("--only")?.split(","));
  // só contagens; nunca imprime preferências
  console.table(
    result.sources.map(({ error, ...r }) => ({ ...r, error: error?.slice(0, 80) ?? "" })),
  );
  console.log("totais", result.totals);
  if (result.totals.errors > 0) process.exitCode = 1;
} finally {
  db.$client.close();
}

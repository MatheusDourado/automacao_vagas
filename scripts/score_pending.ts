// Pontua candidaturas em `discovered` (score determinístico) e as move para scored/below_threshold.
// Uso: node scripts/score_pending.ts [--db <caminho>] [--profile <caminho>] [--preferences <caminho>]
import { fileURLToPath } from "node:url";
import { openDatabase } from "../packages/db/src/index.ts";
import {
  DEFAULT_MASTER_PROFILE_PATH,
  DEFAULT_PREFERENCES_PATH,
  loadMasterProfile,
  loadPreferences,
} from "../packages/profile/src/index.ts";
import { scorePending } from "./lib/cycle.ts";

const flag = (name: string) => {
  const i = process.argv.indexOf(name);
  if (i < 0) return undefined;
  const v = process.argv[i + 1];
  if (!v || v.startsWith("--")) throw new Error(`${name} exige um valor`);
  return v;
};
const dbPath =
  flag("--db") ?? fileURLToPath(new URL("../.local/careerops.sqlite", import.meta.url));
const profile = loadMasterProfile(flag("--profile") ?? DEFAULT_MASTER_PROFILE_PATH);
const preferences = loadPreferences(flag("--preferences") ?? DEFAULT_PREFERENCES_PATH);

const db = openDatabase(dbPath);
try {
  const { pending, stats, scored, promoted } = scorePending(db, profile, preferences);
  console.table([{ pendentes: pending, promovidas: promoted, ...stats }]);
  console.log("top 10");
  console.table(scored.sort((a, b) => b.score - a.score).slice(0, 10));
  if (stats.conflicts > 0) process.exitCode = 1;
} finally {
  db.$client.close();
}

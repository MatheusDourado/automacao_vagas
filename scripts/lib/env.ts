import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));

/** Carrega `.env` (se existir) sem sobrescrever variáveis já definidas. */
export function loadEnv() {
  const file = resolve(root, ".env");
  if (existsSync(file)) process.loadEnvFile(file);
}

export const dataRoot = () => resolve(root, process.env.ORCA_DATA_ROOT || ".local/data");
export const defaultDbPath = () => resolve(dataRoot(), "careerops.sqlite");

export function flag(name: string) {
  const i = process.argv.indexOf(name);
  if (i < 0) return undefined;
  const v = process.argv[i + 1];
  if (!v || v.startsWith("--")) throw new Error(`${name} exige um valor`);
  return v;
}

/** Persistent, logged-in Chromium profile for the application assistant (gitignored). */
export const browserProfileDir = () => resolve(root, ".local/browser-profile");

// Dashboard somente leitura. Uso: node scripts/dashboard.ts [--db <caminho>] [--port 4310]
// Bind fixo em 127.0.0.1; com careerops.dashboard_key no Keychain exige chave (acesso via túnel).
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "../apps/dashboard/src/server.ts";
import { readSecret } from "../packages/secrets/src/index.ts";

const flag = (name: string) => {
  const i = process.argv.indexOf(name);
  if (i < 0) return undefined;
  const v = process.argv[i + 1];
  if (!v || v.startsWith("--")) throw new Error(`${name} exige um valor`);
  return v;
};
const root =
  process.env.ORCA_DATA_ROOT ?? fileURLToPath(new URL("../.local/data", import.meta.url));
const dbPath = flag("--db") ?? join(root, "careerops.sqlite");
const port = Number(flag("--port") ?? 4310);
// Fixed loopback bind: remote access only through a reviewed tunnel ADR, never by env override.
const host = "127.0.0.1";

// Key in Keychain enables remote access via tunnel; without it the page is localhost-only and open.
const accessKey = readSecret("careerops.dashboard_key");
const dash = createServer({ dbPath, port, host, accessKey });
const bound = await dash.start();
console.log(`dashboard em http://${host}:${bound} (db ${dbPath}, somente leitura)`);
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => void dash.close().then(() => process.exit(0)));

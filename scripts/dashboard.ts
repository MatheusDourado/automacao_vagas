// Dashboard somente leitura. Uso: node scripts/dashboard.ts [--db <caminho>] [--port 4310]
// Bind fixo em 127.0.0.1; exige login (usuário/senha no Keychain) porque é exposta por túnel.
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "../apps/dashboard/src/server.ts";
import { readSecret, SERVICES } from "../packages/secrets/src/index.ts";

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

// Login is mandatory: the tunnel must never expose an open dashboard.
const user = readSecret(SERVICES.dashboardUser);
const passHash = readSecret(SERVICES.dashboardPass);
const sessionKey = readSecret(SERVICES.dashboardKey);
if (!user || !passHash || !sessionKey) {
  console.error(
    "dashboard sem login configurado. Crie o usuário (a senha é enviada ao Telegram):\n" +
      "  node scripts/dashboard_user.ts --user <nome>\n" +
      'e grave a chave de sessão: security add-generic-password -U -s careerops.dashboard_key -a careerops -w "$(openssl rand -hex 32)"',
  );
  process.exit(1);
}
const dash = createServer({ dbPath, port, host, auth: { user, passHash, sessionKey } });
const bound = await dash.start();
console.log(`dashboard em http://${host}:${bound} (db ${dbPath}, somente leitura)`);
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => void dash.close().then(() => process.exit(0)));

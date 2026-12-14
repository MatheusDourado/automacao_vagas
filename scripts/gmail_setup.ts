// Move GMAIL_APP_PASSWORD (e GMAIL_USER) do .env para o Keychain e confere o login SMTP.
// Uso: node scripts/gmail_setup.ts
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { verifySmtp } from "../packages/executor/src/index.ts";
import { readSecret, SERVICES, writeSecret } from "../packages/secrets/src/index.ts";

const file = resolve(fileURLToPath(new URL("../", import.meta.url)), ".env");
const lines = existsSync(file) ? readFileSync(file, "utf8").split("\n") : [];
const val = (k: string) =>
  lines
    .find((l) => l.startsWith(`${k}=`))
    ?.slice(k.length + 1)
    .trim()
    .replace(/^(["'])(.*)\1$/, "$2");
const password = val("GMAIL_APP_PASSWORD")?.replace(/\s/g, "");
if (password) {
  const user = val("GMAIL_USER") || val("ORCA_TEST_EMAIL");
  if (!user) throw new Error("GMAIL_USER ou ORCA_TEST_EMAIL ausente no .env");
  writeSecret(SERVICES.gmailUser, user);
  writeSecret(SERVICES.gmailPassword, password);
  const kept = lines.filter((l) => !/^GMAIL_(USER|APP_PASSWORD)=/.test(l));
  writeFileSync(file, kept.join("\n"), { mode: 0o600 });
  chmodSync(file, 0o600);
}
const user = readSecret(SERVICES.gmailUser);
const pass = readSecret(SERVICES.gmailPassword);
if (!user || !pass) throw new Error("sem credenciais Gmail: preencha GMAIL_APP_PASSWORD no .env");
try {
  verifySmtp({ user, password: pass });
  console.log("credenciais Gmail OK");
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}

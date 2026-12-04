// Cria/rotaciona o login da dashboard e envia a senha ao Telegram (nunca imprime).
// Uso: node scripts/dashboard_user.ts --user <nome> [--password-stdin]
import { randomBytes, randomInt } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { telegramApi } from "../apps/bot/src/index.ts";
import { hashPassword } from "../apps/dashboard/src/auth.ts";
import { readSecret, SERVICES, writeSecret } from "../packages/secrets/src/index.ts";
import { flag, loadEnv } from "./lib/env.ts";

loadEnv();
const user = flag("--user");
if (!user || !/^[\w.-]{2,32}$/.test(user))
  throw new Error("--user <nome> exige 2-32 caracteres [A-Za-z0-9_.-]");
const token = readSecret(SERVICES.botToken);
const chatId = readSecret(SERVICES.chatId);
if (!token || !chatId) throw new Error("telegram não configurado (node scripts/telegram_setup.ts)");

const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // sem 0/O/1/l/i
const group = () => Array.from({ length: 5 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
let password = Array.from({ length: 4 }, group).join("-");
if (process.argv.includes("--password-stdin")) {
  password = readFileSync(0, "utf8").trim();
  if (password.length < 12 || /["\\\s]/.test(password))
    throw new Error("senha: mínimo 12 caracteres, sem espaços, aspas ou barra invertida");
}

writeSecret(SERVICES.dashboardUser, user);
writeSecret(SERVICES.dashboardPass, await hashPassword(password));
if (!readSecret(SERVICES.dashboardKey))
  writeSecret(SERVICES.dashboardKey, randomBytes(32).toString("hex"));

const log = resolve(dirname(fileURLToPath(import.meta.url)), "../.local/logs/tunnel.log");
const urls = existsSync(log)
  ? readFileSync(log, "utf8").match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/g)
  : null;
const link = urls?.at(-1) ?? "(túnel ainda sem endereço; veja .local/logs/tunnel.log)";
await telegramApi(token)("sendMessage", {
  chat_id: chatId,
  text: `Dashboard CareerOps\n${link}\nusuário: ${user}\nsenha: ${password}`,
});
console.log("senha enviada ao Telegram");

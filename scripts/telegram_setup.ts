// Descobre o chat_id: envie /start ao bot e rode este script. Nunca imprime o token.
// Uso: node scripts/telegram_setup.ts [--save <chatId>]
import { telegramApi } from "../apps/bot/src/index.ts";
import { readSecret, SERVICES, writeSecret } from "../packages/secrets/src/index.ts";
import { flag, loadEnv } from "./lib/env.ts";

loadEnv();
const token = readSecret(SERVICES.botToken);
if (!token) {
  console.error(
    "telegram não configurado: guarde o token em careerops.telegram.bot_token (veja o runbook)",
  );
  process.exit(1);
}
const save = flag("--save");
if (save) {
  if (!/^-?\d+$/.test(save)) throw new Error("--save exige um chat_id numérico");
  writeSecret(SERVICES.chatId, save);
  console.log("chat_id salvo no Keychain");
} else {
  const api = telegramApi(token);
  const me = (await api("getMe")) as { username: string };
  console.log("bot:", `@${me.username}`);
  const updates = (await api("getUpdates", { timeout: 0 })) as {
    message?: { text?: string; chat: { id: number; type: string; first_name?: string } };
  }[];
  const chats = new Map<number, string>();
  for (const { message } of updates)
    if (message?.chat.type === "private" && message.text?.startsWith("/start"))
      chats.set(message.chat.id, message.chat.first_name ?? "");
  console.table([...chats].map(([chatId, firstName]) => ({ chatId, firstName })));
  if (chats.size === 0) console.log("nenhum /start recebido: envie /start ao bot e rode de novo");
}

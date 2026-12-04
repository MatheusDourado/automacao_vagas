// Bot do Telegram (long polling). Uso: node scripts/bot.ts [--db <caminho>]

import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { latestTunnelUrl, runBot, singleFlight, telegramApi } from "../apps/bot/src/index.ts";
import { openDatabase } from "../packages/db/src/index.ts";
import { executePending } from "../packages/executor/src/index.ts";
import { DEFAULT_SCORING_CONFIG } from "../packages/scoring/src/index.ts";
import { hmacKey, readSecret, SERVICES } from "../packages/secrets/src/index.ts";
import { defaultDbPath, flag, loadEnv } from "./lib/env.ts";
import { mailSender } from "./lib/mail.ts";

loadEnv();
const token = readSecret(SERVICES.botToken);
const chatId = readSecret(SERVICES.chatId);
if (!token || !chatId) {
  console.error("telegram não configurado: veja docs/runbooks/operation.md");
  process.exit(1);
}
const dbPath = flag("--db") ?? defaultDbPath();
mkdirSync(dirname(dbPath), { recursive: true });
const db = openDatabase(dbPath);
const abort = new AbortController();
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => abort.abort());
console.log("bot iniciado");
const run = singleFlight(() => executePending(db, { env: process.env, send: mailSender() }));
try {
  await runBot(
    {
      afterApprove: async () => ({ ...(await run()), to: process.env.ORCA_TEST_EMAIL?.trim() }),
      sweep: run,
      tunnelUrl: () => {
        try {
          return latestTunnelUrl(
            readFileSync(new URL("../.local/logs/tunnel.log", import.meta.url), "utf8"),
          );
        } catch {
          return undefined; // no log yet
        }
      },
      db,
      api: telegramApi(token),
      chatId,
      hmacKey: hmacKey(),
      cutoff: DEFAULT_SCORING_CONFIG.cutoff,
      dryRun: process.env.ORCA_DRY_RUN !== "0",
    },
    abort.signal,
  );
} finally {
  db.$client.close();
}

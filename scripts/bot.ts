// Bot do Telegram (long polling). Uso: node scripts/bot.ts [--db <caminho>]

import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  latestTunnelUrl,
  prepareRequested,
  runBot,
  singleFlight,
  telegramApi,
} from "../apps/bot/src/index.ts";
import { assistPending } from "../packages/apply/src/index.ts";
import { openDatabase } from "../packages/db/src/index.ts";
import { DRAFT_BUSY, draftApplication, draftInFlight } from "../packages/draft/src/index.ts";
import { executePending } from "../packages/executor/src/index.ts";
import { runJson } from "../packages/llm/src/index.ts";
import { DEFAULT_MASTER_PROFILE_PATH, loadMasterProfile } from "../packages/profile/src/index.ts";
import { DEFAULT_SCORING_CONFIG } from "../packages/scoring/src/index.ts";
import { hmacKey, readSecret, SERVICES } from "../packages/secrets/src/index.ts";
import { browserProfileDir, dataRoot, defaultDbPath, flag, loadEnv } from "./lib/env.ts";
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
// One lane: the executor and manual drafts never overlap, and neither overlaps itself.
let lane: Promise<unknown> = Promise.resolve();
const exclusive = <T>(fn: () => Promise<T>) => {
  const r = lane.then(fn);
  lane = r.catch(() => {});
  return r;
};
const run = singleFlight(() =>
  exclusive(() => executePending(db, { env: process.env, send: mailSender() })),
);
const model = process.env.ORCA_LLM_MODEL || undefined;
const botDeps = {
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
};
const prepare = singleFlight(() =>
  exclusive(() =>
    prepareRequested(
      botDeps,
      async (id) => {
        const r = await draftApplication(db, id, {
          profile: loadMasterProfile(DEFAULT_MASTER_PROFILE_PATH),
          dataRoot: dataRoot(),
          llm: (schema, req) => runJson(schema, { ...req, ...(model && { model }) }),
          ...(model && { model }),
        });
        return r.ok ? r : { ...r, busy: r.error === DRAFT_BUSY };
      },
      (id) => draftInFlight(db, id, new Date()),
    ),
  ),
);
// Assistant (dry-run, stops before the final submit): own single-flight, outside the lane (browser only).
const assistSweep = singleFlight(async () => {
  const { person } = loadMasterProfile(DEFAULT_MASTER_PROFILE_PATH);
  return assistPending(db, {
    api: botDeps.api,
    chatId,
    candidate: {
      name: person.name,
      email: person.email,
      phone: person.phone,
      linkedin: person.links.linkedin,
    },
    dataRoot: dataRoot(),
    profileDir: browserProfileDir(),
    headed: process.env.ORCA_ASSIST_HEADED === "1",
  });
});
const sweep = async () => {
  await prepare();
  const sent = await run();
  await assistSweep().catch((e: Error) => console.error(`assistente: ${e.message}`));
  return sent;
};
try {
  await runBot(
    {
      ...botDeps,
      afterApprove: async () => ({ ...(await run()), to: process.env.ORCA_TEST_EMAIL?.trim() }),
      sweep,
    },
    abort.signal,
  );
} finally {
  db.$client.close();
}

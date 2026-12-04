// Um ciclo: ingestão → pontuação → rascunho dos N melhores → notificação (Telegram) → execução (dry-run).
// Uso: node scripts/pipeline.ts [--db <caminho>] [--limit N] [--no-ingest]

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { notify, telegramApi, unnotifiedApprovals } from "../apps/bot/src/index.ts";
import { beat, draftableApplications, openDatabase } from "../packages/db/src/index.ts";
import { draftApplication } from "../packages/draft/src/index.ts";
import { executePending } from "../packages/executor/src/index.ts";
import { runJson } from "../packages/llm/src/index.ts";
import {
  DEFAULT_MASTER_PROFILE_PATH,
  DEFAULT_PREFERENCES_PATH,
  loadMasterProfile,
  loadPreferences,
} from "../packages/profile/src/index.ts";
import { DEFAULT_SCORING_CONFIG } from "../packages/scoring/src/index.ts";
import { hmacKey, readSecret, SERVICES } from "../packages/secrets/src/index.ts";
import { activeSourceFilter, ingestAll, scorePending } from "./lib/cycle.ts";
import { dataRoot, defaultDbPath, flag, loadEnv } from "./lib/env.ts";
import { mailSender } from "./lib/mail.ts";

loadEnv();
const dbPath = flag("--db") ?? defaultDbPath();
const limit = Number(flag("--limit") ?? 1);
if (!Number.isInteger(limit) || limit < 0) throw new Error("--limit deve ser um inteiro >= 0");
const model = process.env.ORCA_LLM_MODEL || undefined;

const profile = loadMasterProfile(DEFAULT_MASTER_PROFILE_PATH);
const preferences = loadPreferences(DEFAULT_PREFERENCES_PATH);
mkdirSync(dirname(dbPath), { recursive: true });
const db = openDatabase(dbPath);
const summary: Record<string, unknown> = {};
try {
  if (!process.argv.includes("--no-ingest")) {
    const r = await ingestAll(db, preferences);
    summary.ingest = r.totals;
  }
  const s = scorePending(db, profile, preferences);
  summary.score = { pendentes: s.pending, promovidas: s.promoted, ...s.stats };

  // `drafting` = pedido de ajuste do Telegram; `scored` = aprovadas pelo corte e ainda sem rascunho.
  const active = activeSourceFilter();
  const candidates = draftableApplications(db)
    .filter(active)
    .sort((a, b) => Number(b.status === "drafting") - Number(a.status === "drafting"))
    .slice(0, limit);
  summary.drafts = [];
  for (const c of candidates) {
    const r = await draftApplication(db, c.id, {
      profile,
      dataRoot: dataRoot(),
      llm: (schema, req) => runJson(schema, { ...req, ...(model && { model }) }),
      ...(model && { model }),
    });
    (summary.drafts as unknown[]).push({ ...c, ...r });
  }

  const token = readSecret(SERVICES.botToken);
  const chatId = readSecret(SERVICES.chatId);
  if (!token || !chatId) summary.notify = "telegram não configurado";
  else {
    const deps = {
      db,
      api: telegramApi(token),
      chatId,
      hmacKey: hmacKey(),
      cutoff: DEFAULT_SCORING_CONFIG.cutoff,
      dryRun: process.env.ORCA_DRY_RUN !== "0",
    };
    const ids = unnotifiedApprovals(db);
    for (const id of ids) await notify(deps, id);
    summary.notify = `${ids.length} enviada(s)`;
  }

  try {
    summary.execute = await executePending(db, { env: process.env, send: mailSender() });
  } catch (error) {
    summary.execute = `erro: ${(error as Error).message}`;
    process.exitCode = 1;
  }
  beat(db, "worker", summary, new Date().toISOString());
  console.log(JSON.stringify(summary, null, 2));
} finally {
  db.$client.close();
}

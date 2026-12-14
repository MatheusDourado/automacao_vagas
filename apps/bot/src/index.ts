import { createHmac, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { applicationStatusSchema, statusLabel } from "@careerops/contracts";
import {
  actions,
  applications,
  approvals,
  type CareerDatabase,
  currentArtifactSet,
  decideApproval,
  enqueueAction,
  funnelCounts,
  heartbeats,
  jobs,
  beat,
  transition,
} from "@careerops/db";
import { and, eq } from "drizzle-orm";
import { escapeHtml, renderCard } from "./card.ts";
import { type Api, type Fetch, telegramApi } from "./telegram.ts";

export { type Api, type Fetch, telegramApi } from "./telegram.ts";

export type BotDeps = {
  db: CareerDatabase;
  api: Api;
  chatId: string;
  hmacKey: string;
  now?: () => Date;
  log?: (message: string) => void;
  /** Recorded on the queued action; the executor still enforces ORCA_DRY_RUN itself. */
  dryRun?: boolean;
  /** Score cutoff shown on the card (from config/scoring.json). */
  cutoff?: number;
  /** Runs the executor after a new approval; the result drives the follow-up message. `to` is the destination address. */
  afterApprove?: () => Promise<{ sent: number; failed: number; to?: string | undefined }>;
  /** Safety-net run every 60 s in runBot. */
  sweep?: () => Promise<unknown>;
  /** Current public tunnel URL (injected reader); announced once per change. */
  tunnelUrl?: () => string | undefined;
};

/** Last `https://*.trycloudflare.com` in the cloudflared log text. */
/**
 * Quick tunnels expire on Cloudflare's side; cloudflared then retries forever with
 * "Tunnel not found". Dead when that error comes after the last URL it printed.
 */
export const tunnelDead = (log: string) => {
  const dead = log.lastIndexOf("Tunnel not found");
  return dead >= 0 && dead > log.lastIndexOf(".trycloudflare.com");
};

export const latestTunnelUrl = (log: string) => log.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/g)?.at(-1);

/** Sends one Telegram message when the tunnel URL differs from the last stored one (the installed PWA is bound to it). */
export async function announceTunnel(deps: BotDeps) {
  const url = deps.tunnelUrl?.();
  if (!url || kvGet(deps.db, "bot:tunnel")?.url === url) return;
  await deps.api("sendMessage", { chat_id: deps.chatId, text: `🔗 Novo endereço do CareerOps: ${url} — reinstale o app se ele parar de abrir.` });
  kvSet(deps.db, "bot:tunnel", { url }, (deps.now ?? (() => new Date()))());
}

/** Concurrent callers share the in-flight run, so two executions never overlap. */
export const singleFlight = <T>(fn: () => Promise<T>) => {
  let running: Promise<T> | undefined;
  return () => (running ??= fn().finally(() => (running = undefined)));
};

const mask = (email: string) => email.replace(/^(.{1,2})[^@]*(@.*)$/, "$1***$2");

const ACTIONS = {
  approve: "✅ Aprovado — envio de teste em andamento",
  adjust: "✏️ Ajuste solicitado",
  snooze: "⏰ Adiada",
  discard: "🗑️ Descartada",
  applied: "✔️ Candidatura registrada",
} as const;
const STATUS_EMOJI = {
  discovered: "🔎",
  filtered_out: "🚫",
  scored: "🧮",
  below_threshold: "📉",
  drafting: "📝",
  draft_failed: "💥",
  pending_approval: "⏳",
  approved: "✅",
  discarded: "🗑️",
  snoozed: "⏰",
  sending: "📤",
  sent: "📬",
  submitted_manually: "✔️",
  action_failed: "❌",
} as const;
type Action = keyof typeof ACTIONS;

export const callbackMac = (
  key: string,
  action: string,
  approvalId: string,
  nonce: string,
  artifactSetHash: string,
) =>
  createHmac("sha256", key)
    .update([action, approvalId, nonce, artifactSetHash].join("|"))
    .digest("hex")
    .slice(0, 10);

// Small key/value store on the heartbeats table (offset, pending revision, notified approvals).
const kvGet = (db: CareerDatabase, key: string) =>
  db.select().from(heartbeats).where(eq(heartbeats.component, key)).get()?.info as
    | Record<string, unknown>
    | null
    | undefined;
const kvSet = (db: CareerDatabase, key: string, value: unknown, at: Date) =>
  beat(db, key, value ?? undefined, at.toISOString());

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

type Criterion = { name: string; value: number };
type AtsLine = { coverage: number; missingTerms: string[]; lang: string; languageOk: boolean };
type Assessment = { criteria?: Criterion[]; blocking?: string[]; passes?: boolean };

/** Sends the CV PDF and the approval message with signed buttons; marks the approval as notified. */
export async function notify(deps: BotDeps, approvalId: string) {
  const { db, api, chatId } = deps;
  const row = db
    .select({ approval: approvals, app: applications, job: jobs })
    .from(approvals)
    .innerJoin(applications, eq(applications.id, approvals.applicationId))
    .innerJoin(jobs, eq(jobs.id, applications.jobId))
    .where(eq(approvals.id, approvalId))
    .get();
  if (!row) throw new Error(`aprovação inexistente: ${approvalId}`);
  const set = currentArtifactSet(db, row.app.id);
  if (set?.hash !== row.approval.artifactSetHash) throw new Error("artefatos não conferem com a aprovação");
  const email = JSON.parse(readFileSync(set.paths.email, "utf8")) as { subject: string; body: string };
  const assessment = (row.app.assessment ?? {}) as Assessment;
  const gaps = [
    ...(assessment.blocking ?? []),
    ...(assessment.criteria ?? []).filter((c) => c.value < 0.5).map((c) => c.name),
  ];
  const cv = JSON.parse(readFileSync(set.paths.json, "utf8")) as { ats?: AtsLine; generator?: { provider?: string; fallback?: boolean } };
  const text = renderCard({
    company: row.job.company,
    title: row.job.title,
    url: row.job.url,
    sourceId: row.job.sourceId,
    facts: row.job.facts,
    score: row.app.score ?? 0,
    cutoff: deps.cutoff,
    passes: assessment.passes,
    criteria: assessment.criteria ?? [],
    gaps,
    ats: cv.ats,
    generator: cv.generator,
    email,
  });
  const button = (action: Action, label: string) => ({
    text: label,
    callback_data: `${action}:${approvalId}:${callbackMac(deps.hmacKey, action, approvalId, row.approval.nonce, row.approval.artifactSetHash)}`,
  });
  await api(
    "sendDocument",
    {
      chat_id: chatId,
      caption: clip(`CV — ${row.job.company} — ${row.job.title}${cv.ats ? ` (${cv.ats.lang === "en" ? "inglês" : "português"})` : ""}`, 200),
    },
    { field: "document", path: set.paths.pdf },
  );
  await api("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    link_preview_options: { is_disabled: true },
    reply_markup: {
      inline_keyboard: [
        [button("approve", "✅ Aprovar"), button("adjust", "✏️ Ajustar")],
        [button("snooze", "⏰ Depois"), button("discard", "🗑️ Descartar")],
        [button("applied", "✔️ Já me candidatei")],
      ],
    },
  });
  kvSet(db, `bot:notified:${approvalId}`, { at: new Date().toISOString() }, (deps.now ?? (() => new Date()))());
}

type DraftOutcome = { ok: true } | { ok: false; error: string; busy?: boolean };

/** Applications in `drafting` (dashboard request or Telegram revision): ack, draft, then send the card. Any source. */
export async function prepareRequested(
  deps: BotDeps,
  draft: (applicationId: string) => Promise<DraftOutcome>,
  busy: (applicationId: string) => boolean = () => false,
) {
  const rows = deps.db
    .select({ id: applications.id, company: jobs.company, title: jobs.title })
    .from(applications)
    .innerJoin(jobs, eq(jobs.id, applications.jobId))
    .where(eq(applications.status, "drafting"))
    .all();
  const say = (text: string) => deps.api("sendMessage", { chat_id: deps.chatId, text, parse_mode: "HTML" });
  let done = 0;
  for (const r of rows) {
    if (busy(r.id)) continue; // another run (pipeline) holds the draft
    await say(`⏳ Preparando candidatura: ${escapeHtml(r.company)} · ${escapeHtml(r.title)}`);
    let out: DraftOutcome;
    try {
      out = await draft(r.id);
    } catch (error) {
      out = { ok: false, error: (error as Error).message };
    }
    if (out.ok) {
      for (const id of unnotifiedApprovals(deps.db)) await notify(deps, id);
      done++;
    } else if (!out.busy) await say(`❌ Não consegui preparar: ${escapeHtml(clip(out.error, 200))}`);
  }
  return done;
}

/** Approvals still pending on applications awaiting approval that were not sent to Telegram yet. */
export function unnotifiedApprovals(db: CareerDatabase) {
  return db
    .select({ id: approvals.id })
    .from(approvals)
    .innerJoin(applications, eq(applications.id, approvals.applicationId))
    .where(and(eq(approvals.status, "pending"), eq(applications.status, "pending_approval")))
    .all()
    .map((a) => a.id)
    .filter((id) => !kvGet(db, `bot:notified:${id}`));
}

type Update = {
  update_id: number;
  message?: { chat: { id: number }; from?: { id: number }; text?: string };
  callback_query?: {
    id: string;
    from: { id: number };
    data?: string;
    message?: { message_id: number; chat: { id: number }; text?: string };
  };
};

export async function handleUpdate(deps: BotDeps, update: Update) {
  const { db, api, chatId } = deps;
  const now = (deps.now ?? (() => new Date()))();
  const at = now.toISOString();
  const cb = update.callback_query;
  const msg = update.message;
  const fromId = cb?.from.id ?? msg?.from?.id;
  const inChat = cb ? cb.message?.chat.id : msg?.chat.id;
  if (String(fromId) !== chatId || String(inChat) !== chatId) {
    (deps.log ?? console.warn)(`update ${update.update_id} ignorado: remetente fora da allowlist`);
    return;
  }

  if (msg?.text !== undefined) {
    const text = msg.text.trim();
    if (text === "/status") {
      const counts = funnelCounts(db);
      const lines = applicationStatusSchema.options
        .filter((k) => counts[k])
        .map((k) => `${STATUS_EMOJI[k]} ${statusLabel(k).replace(/^./, (c) => c.toUpperCase())}: <b>${counts[k]}</b>`);
      await api("sendMessage", {
        chat_id: chatId,
        parse_mode: "HTML",
        text: ["📊 <b>Funil de candidaturas</b>", ...(lines.length ? lines : ["Nenhuma candidatura ainda."])].join("\n"),
      });
      return;
    }
    const awaiting = kvGet(db, "bot:awaiting") as { approvalId?: string } | null | undefined;
    if (awaiting?.approvalId && !text.startsWith("/")) {
      const ap = db.select().from(approvals).where(eq(approvals.id, awaiting.approvalId)).get();
      const app = ap && db.select().from(applications).where(eq(applications.id, ap.applicationId)).get();
      kvSet(db, "bot:awaiting", undefined, now);
      const t =
        app?.status === "pending_approval" &&
        transition(db, {
          applicationId: app.id,
          expectedVersion: app.version,
          to: "drafting",
          actor: "bot",
          at,
          detail: `revisão: ${clip(text, 1000)}`,
        });
      await api("sendMessage", {
        chat_id: chatId,
        text: t && t.ok ? "✏️ Ajuste registrado; novo rascunho na próxima execução." : "⚠️ A candidatura não está mais aguardando aprovação.",
      });
    }
    return;
  }
  if (!cb?.data) return;

  const answer = (text: string) => api("answerCallbackQuery", { callback_query_id: cb.id, text });
  const [action, approvalId, mac] = cb.data.split(":");
  if (action === "done") return void (await answer("Decisão já registrada."));
  const approval = approvalId ? db.select().from(approvals).where(eq(approvals.id, approvalId)).get() : undefined;
  if (!approval || !(action && action in ACTIONS)) return void (await answer("Aprovação não encontrada."));
  const expected = Buffer.from(callbackMac(deps.hmacKey, action, approval.id, approval.nonce, approval.artifactSetHash));
  const given = Buffer.from(mac ?? "");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    (deps.log ?? console.warn)(`callback ${cb.id} com assinatura inválida`);
    return void (await answer("Botão inválido ou adulterado."));
  }
  const app = db.select().from(applications).where(eq(applications.id, approval.applicationId)).get();
  if (!app) return void (await answer("Candidatura não encontrada."));
  const job = db.select().from(jobs).where(eq(jobs.id, app.jobId)).get();
  const mark = (a: Action, l: string) => ({
    text: l,
    callback_data: `${a}:${approval.id}:${callbackMac(deps.hmacKey, a, approval.id, approval.nonce, approval.artifactSetHash)}`,
  });
  const finish = async (label: string, keepApplied = true) => {
    await answer(label);
    // Edit only the keyboard so the formatted card (bold, quote) is preserved; an approved card keeps "Já me candidatei".
    if (cb.message)
      await api("editMessageReplyMarkup", {
        chat_id: chatId,
        message_id: cb.message.message_id,
        reply_markup: {
          inline_keyboard: [
            [{ text: label, callback_data: "done" }],
            ...(keepApplied && action === "approve" ? [[mark("applied", "✔️ Já me candidatei")]] : []),
          ],
        },
      });
  };
  const queue = () =>
    enqueueAction(db, {
      id: `act-${approval.id}`,
      applicationId: app.id,
      approvalId: approval.id,
      idempotencyKey: approval.id,
      destination: job?.url ?? "desconhecido",
      dryRun: deps.dryRun ?? true,
      at,
    });

  if (action === "applied") {
    // Manual application on the platform: allowed while pending or after sending; a repeat is a no-op.
    if (app.status === "submitted_manually") return void (await finish(ACTIONS.applied, false));
    if (app.status !== "pending_approval" && app.status !== "sent")
      return void (await answer("A candidatura mudou de estado."));
    const t = transition(db, {
      applicationId: app.id,
      expectedVersion: app.version,
      to: "submitted_manually",
      actor: "bot",
      at,
      detail: "candidatura feita na plataforma",
    });
    if (!t.ok) return void (await answer("A candidatura mudou de estado."));
    return void (await finish(ACTIONS.applied, false));
  }

  // Repeats are idempotent: the stored decision wins, the action key is unique.
  if (approval.status === "approved" && action === "approve") {
    queue();
    return void (await answer("Já aprovada."));
  }
  if (approval.status === "approved" || approval.status === "rejected")
    return void (await answer(`Já decidida: ${approval.status === "approved" ? "aprovada" : "rejeitada"}.`));
  if (approval.status === "superseded") return void (await answer("Aprovação substituída por uma versão mais nova."));
  if (approval.status === "expired" || approval.expiresAt <= at) {
    decideApproval(db, { nonce: approval.nonce, decision: "rejected", by: "bot", at }); // marks expired
    return void (await answer("Aprovação expirada."));
  }
  if (app.status !== "pending_approval") return void (await answer("A candidatura mudou de estado."));
  if (currentArtifactSet(db, app.id)?.hash !== approval.artifactSetHash)
    return void (await answer("Os artefatos mudaram; aprovação inválida."));

  const move = (to: "approved" | "discarded" | "snoozed") =>
    transition(db, { applicationId: app.id, expectedVersion: app.version, to, actor: "bot", at });
  if (action === "approve" || action === "discard") {
    const d = decideApproval(db, {
      nonce: approval.nonce,
      decision: action === "approve" ? "approved" : "rejected",
      by: String(cb.from.id),
      at,
    });
    if (!d.ok) return void (await answer(`Aprovação não registrada (${d.error}).`));
    move(action === "approve" ? "approved" : "discarded");
    if (action === "approve") {
      queue();
      await followUp(deps, approval.id);
    }
  } else if (action === "snooze") move("snoozed");
  else {
    kvSet(db, "bot:awaiting", { approvalId: approval.id }, now);
    await api("sendMessage", { chat_id: chatId, text: "✏️ Envie o texto do ajuste desejado." });
  }
  await finish(ACTIONS[action as Action]);
}

async function followUp(deps: BotDeps, approvalId: string) {
  if (!deps.afterApprove) return;
  try {
    const r = await deps.afterApprove();
    const row = deps.db.select().from(actions).where(eq(actions.id, `act-${approvalId}`)).get();
    const text =
      r.sent > 0 && row?.status === "done"
        ? `📬 Envio de teste concluído para ${mask(r.to ?? "destino de teste")}`
        : `❌ Envio falhou: ${clip(row?.error ?? "sem detalhe", 200)}`;
    await deps.api("sendMessage", { chat_id: deps.chatId, text });
  } catch (error) {
    (deps.log ?? console.error)(`afterApprove: ${(error as Error).message}`);
    await deps.api("sendMessage", { chat_id: deps.chatId, text: `❌ Envio falhou: ${clip((error as Error).message, 200)}` }).catch(() => {});
  }
}

/** Long polling loop; stops when `signal` aborts. Offset survives restarts in the heartbeats table. */
export async function runBot(deps: BotDeps, signal: AbortSignal, pollSeconds = 30) {
  const now = deps.now ?? (() => new Date());
  let offset = (kvGet(deps.db, "bot:offset")?.offset as number | undefined) ?? 0;
  let lastBeat = 0;
  let lastSweep = Date.now();
  while (!signal.aborted) {
    if (Date.now() - lastSweep >= 60_000) {
      lastSweep = Date.now();
      await announceTunnel(deps).catch((e: Error) => (deps.log ?? console.error)(`tunnel: ${e.message}`));
      // not awaited: a long draft must not stall Telegram polling (the sweep is single-flight)
      void deps.sweep?.().catch((e: Error) => (deps.log ?? console.error)(`sweep: ${e.message}`));
    }
    if (Date.now() - lastBeat >= 60_000) {
      beat(deps.db, "bot", { offset }, now().toISOString());
      lastBeat = Date.now();
    }
    try {
      const updates = (await deps.api("getUpdates", {
        offset,
        timeout: pollSeconds,
        allowed_updates: ["message", "callback_query"],
      })) as Update[];
      for (const u of updates) {
        try {
          await handleUpdate(deps, u);
        } catch (error) {
          (deps.log ?? console.error)(`update ${u.update_id}: ${(error as Error).message}`);
        }
        offset = u.update_id + 1;
        kvSet(deps.db, "bot:offset", { offset }, now());
      }
    } catch (error) {
      (deps.log ?? console.error)(`getUpdates: ${(error as Error).message}`);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

import { join } from "node:path";
import { applications, type CareerDatabase, currentArtifactSet, events, jobs } from "@careerops/db";
import { and, eq } from "drizzle-orm";
import {
  type AssistInput,
  assist,
  type Candidate,
  type Outcome,
  pickAdapter,
} from "./assistant.ts";

type Api = (
  method: string,
  params?: Record<string, unknown>,
  file?: { field: string; path: string },
) => Promise<unknown>;

export type AssistDeps = {
  api: Api;
  chatId: string;
  candidate: Candidate;
  dataRoot: string;
  profileDir: string;
  headed?: boolean;
  now?: () => Date;
  /** Injectable for tests. */
  run?: (input: AssistInput) => Promise<Outcome>;
  /** Only applications sent within this window are considered (default 30 min). */
  windowMs?: number;
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** After the dry-run e-mail: runs the assistant once per sent application whose URL matches an adapter. */
export async function assistPending(db: CareerDatabase, deps: AssistDeps) {
  const now = (deps.now ?? (() => new Date()))();
  const since = new Date(now.getTime() - (deps.windowMs ?? 30 * 60_000)).toISOString();
  const rows = db
    .select({ app: applications, job: jobs, sentAt: events.at })
    .from(events)
    .innerJoin(applications, eq(applications.id, events.applicationId))
    .innerJoin(jobs, eq(jobs.id, applications.jobId))
    .where(
      and(eq(events.actor, "executor"), eq(events.to, "sent"), eq(applications.status, "sent")),
    )
    .all()
    .filter((r) => r.sentAt >= since);
  let done = 0;
  for (const { app, job } of rows) {
    const assisted = db
      .select({ id: events.id })
      .from(events)
      .where(and(eq(events.applicationId, app.id), eq(events.actor, "assistant")))
      .get();
    let adapter: ReturnType<typeof pickAdapter>;
    try {
      adapter = pickAdapter(job.url);
    } catch {} // malformed URL: no adapter
    const set = currentArtifactSet(db, app.id);
    if (assisted || !adapter || !set) continue;
    const at = now.toISOString();
    const outcome = await (deps.run ?? assist)({
      url: job.url,
      candidate: deps.candidate,
      cvPath: set.paths.pdf,
      profileDir: deps.profileDir,
      outDir: join(deps.dataRoot, "artifacts", "assistant"),
      label: `${app.id}-${at.replace(/[^\d]/g, "")}`,
      adapter,
      ...(deps.headed && { headed: true }),
    }).catch(
      (e: Error): Outcome => ({
        adapter,
        status: `erro: ${e.message.slice(0, 160)}`,
        unanswered: [],
        filled: [],
      }),
    );
    db.insert(events)
      .values({
        id: `${app.id}:assist:${at}`,
        applicationId: app.id,
        from: "sent",
        to: "sent",
        actor: "assistant",
        at,
        detail: JSON.stringify({
          adapter: outcome.adapter,
          status: outcome.status,
          unanswered: outcome.unanswered,
        }),
      })
      .run();
    const status =
      outcome.status === "precisa de login" ? "precisa de login/ação manual" : outcome.status;
    // Clip the pieces, not the HTML: a cut tag would make Telegram reject the caption.
    const caption = [
      `🤖 <b>Assistente de candidatura</b>: ${esc(clip(job.company, 80))} · ${esc(clip(job.title, 120))}`,
      `Status: ${esc(clip(status, 200))}`,
      ...(outcome.unanswered.length
        ? [`Sem resposta (preencha você): ${esc(clip(outcome.unanswered.join("; "), 500))}`]
        : []),
      `<a href="${esc(job.url)}">Abrir vaga</a>`,
      "Revise e toque em Enviar na plataforma; depois use ✔️ Já me candidatei",
    ].join("\n");
    const chat = { chat_id: deps.chatId, parse_mode: "HTML" };
    if (outcome.screenshot)
      await deps.api(
        "sendPhoto",
        { ...chat, caption },
        { field: "photo", path: outcome.screenshot },
      );
    else
      await deps.api("sendMessage", {
        ...chat,
        text: caption,
        link_preview_options: { is_disabled: true },
      });
    done++;
  }
  return done;
}

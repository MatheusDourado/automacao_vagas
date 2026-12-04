import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  actions,
  applications,
  approvals,
  beat,
  type CareerDatabase,
  completeAction,
  currentArtifactSet,
  failAction,
  jobs,
  transition,
} from "@careerops/db";
import { asc, eq } from "drizzle-orm";

export type MailMessage = { to: string; subject: string; body: string; attachment: string };
// A sender may return the provider message id; it becomes external_id "smtp:<id>".
export type MailSender = (message: MailMessage) => void | string | Promise<void | string>;
export type ExecutorDeps = {
  env: Record<string, string | undefined>;
  send: MailSender;
  now?: () => Date;
};

// Values arrive as argv items, never interpolated into the script.
const SCRIPT = `on run argv
  set theAttachment to POSIX file (item 4 of argv)
  tell application "Mail"
    -- visible:false or no sender makes Mail park the message in Drafts while send reports nothing
    set m to make new outgoing message with properties {subject:(item 2 of argv), content:(item 3 of argv), visible:true}
    tell m
      set sender to (item 1 of argv)
      make new to recipient at end of to recipients with properties {address:(item 1 of argv)}
      make new attachment with properties {file name:theAttachment} at after the last paragraph
    end tell
    delay 2
    if not (send m) then error "Mail.app recusou o envio"
  end tell
end run
`;

/** Sends through Mail.app (account already configured on the Mac). `exec` is injectable for tests. */
export const mailAppSender =
  (exec: typeof execFileSync = execFileSync): MailSender =>
  (m) => {
    exec("osascript", ["-", m.to, m.subject, m.body, m.attachment], {
      input: SCRIPT,
      stdio: ["pipe", "pipe", "pipe"],
    });
  };

export { buildMime, smtpSender, verifySmtp } from "./smtp.ts";

/** Sends every queued action after re-verifying approval, expiry and the artifact set hash. */
export async function executePending(db: CareerDatabase, deps: ExecutorDeps) {
  // Anything but exactly "0" is dry-run; the production path is not authorized yet (ADR 0005).
  if (deps.env.ORCA_DRY_RUN === "0") throw new Error("produção não autorizada");
  const now = deps.now ?? (() => new Date());
  const result = { sent: 0, failed: 0 };
  const queued = db
    .select()
    .from(actions)
    .where(eq(actions.status, "queued"))
    .orderBy(asc(actions.createdAt))
    .all();
  for (const action of queued) {
    const at = now().toISOString();
    const app = db
      .select()
      .from(applications)
      .where(eq(applications.id, action.applicationId))
      .get();
    const approval = db.select().from(approvals).where(eq(approvals.id, action.approvalId)).get();
    const job = app && db.select().from(jobs).where(eq(jobs.id, app.jobId)).get();
    const fail = (error: string) => {
      failAction(db, { id: action.id, at, error });
      result.failed++;
    };
    // Another process is sending it right now: leave it alone (never fail or resend an in-flight action).
    if (app?.status === "sending") continue;
    // A queued action on an application not in `approved` may already have been sent: never resend.
    if (!app || !job || app.status !== "approved") {
      fail(`estado inesperado: ${app?.status ?? "candidatura ausente"}`);
      continue;
    }
    let version = app.version;
    const to = (status: "sending" | "sent" | "action_failed") => {
      const t = transition(db, {
        applicationId: app.id,
        expectedVersion: version,
        to: status,
        actor: "executor",
        at,
      });
      if (t.ok) version = t.version;
      return t.ok;
    };
    // Optimistic claim: if another process (bot sweep or pipeline) moved it first, it owns the send.
    if (!to("sending")) continue;
    const set = currentArtifactSet(db, app.id);
    const testEmail = deps.env.ORCA_TEST_EMAIL?.trim();
    const problem =
      action.dryRun !== 1
        ? "ação não é dry-run"
        : approval?.status !== "approved"
          ? "aprovação não está aprovada"
          : approval.expiresAt <= at
            ? "aprovação expirada"
            : set?.hash !== approval.artifactSetHash
              ? "artefatos não conferem com a aprovação"
              : !testEmail
                ? "ORCA_TEST_EMAIL ausente"
                : undefined;
    if (problem || !set || !testEmail) {
      fail(problem ?? "conjunto de artefatos ausente");
      to("action_failed");
      continue;
    }
    let messageId: string | void;
    try {
      const email = JSON.parse(readFileSync(set.paths.email, "utf8")) as {
        subject: string;
        body: string;
      };
      messageId = await deps.send({
        to: testEmail,
        subject: email.subject, // dry-run is still marked by the recipient (test address) and the body footer
        body: `${email.body}\n\n--\nDestino real: ${job.url}; dry-run`,
        attachment: set.paths.pdf,
      });
    } catch (error) {
      // execFileSync messages echo argv (recipient, subject, body): store only the exit info and stderr.
      const e = error as Error & { status?: number; stderr?: Buffer | string };
      const detail =
        e.status === undefined ? e.message : `status ${e.status} ${String(e.stderr ?? "")}`;
      fail(`envio falhou: ${detail.replace(/[\w.+-]+@[\w.-]+/g, "***@***").slice(0, 200)}`.trim());
      to("action_failed");
      continue;
    }
    completeAction(db, {
      id: action.id,
      at,
      externalId: messageId ? `smtp:${messageId}` : `mail.app:${at}`,
    });
    to("sent");
    result.sent++;
  }
  beat(db, "executor", result, now().toISOString());
  return result;
}

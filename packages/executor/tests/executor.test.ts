import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  actions,
  applications,
  createApplication,
  createApproval,
  currentArtifactSet,
  decideApproval,
  enqueueAction,
  insertArtifact,
  openDatabase,
  transition,
} from "@careerops/db";
import { describe, expect, it } from "vitest";
import { executePending, type MailMessage, mailAppSender } from "../src/index.ts";

const at = "2026-12-03T12:00:00.000Z";
const env = { ORCA_TEST_EMAIL: "teste@example.com" };

function setup(expiresAt = "2026-12-06T12:00:00.000Z") {
  const dir = mkdtempSync(join(tmpdir(), "exec-"));
  const db = openDatabase(join(dir, "s.sqlite"));
  createApplication(db, {
    applicationId: "app-1",
    jobId: "job-1",
    job: {
      sourceId: "s",
      externalId: "1",
      company: "Acme",
      title: "Backend",
      url: "https://acme.example/jobs/1",
      description: "d",
    },
    at,
  });
  for (const [v, to] of [
    [0, "scored"],
    [1, "drafting"],
    [2, "pending_approval"],
  ] as const)
    transition(db, { applicationId: "app-1", expectedVersion: v, to, actor: "t", at });
  const v1 = join(dir, "artifacts", "app-1", "v1");
  mkdirSync(v1, { recursive: true });
  writeFileSync(join(v1, "cv.pdf"), "pdf");
  writeFileSync(join(v1, "cv.json"), "{}");
  writeFileSync(join(v1, "email.json"), JSON.stringify({ subject: "Olá", body: "Corpo" }));
  insertArtifact(db, {
    id: "a1",
    applicationId: "app-1",
    kind: "cv_pdf",
    path: join(v1, "cv.pdf"),
    sha256: "a".repeat(64),
    generator: {},
    at,
  });
  createApproval(db, {
    id: "ap-1",
    applicationId: "app-1",
    artifactSetHash: currentArtifactSet(db, "app-1")?.hash ?? "",
    nonce: "n1",
    expiresAt,
    at,
  });
  decideApproval(db, { nonce: "n1", decision: "approved", by: "42", at });
  transition(db, { applicationId: "app-1", expectedVersion: 3, to: "approved", actor: "bot", at });
  enqueueAction(db, {
    id: "act-1",
    applicationId: "app-1",
    approvalId: "ap-1",
    idempotencyKey: "ap-1",
    destination: "https://acme.example/jobs/1",
    dryRun: true,
    at,
  });
  const sent: MailMessage[] = [];
  const deps = { env, now: () => new Date(at), send: (m: MailMessage) => void sent.push(m) };
  return { v1, db, deps, sent, status: () => db.select().from(applications).get()?.status };
}

describe("executor", () => {
  it("sends a dry-run email to the test address with prefix and footer, once", async () => {
    const t = setup();
    expect(await executePending(t.db, t.deps)).toEqual({ sent: 1, failed: 0 });
    expect(t.sent).toEqual([
      {
        to: "teste@example.com",
        subject: "[TESTE CareerOps] Olá",
        body: "Corpo\n\n--\nDestino real: https://acme.example/jobs/1; dry-run",
        attachment: join(t.v1, "cv.pdf"),
      },
    ]);
    expect(t.status()).toBe("sent");
    expect(t.db.select().from(actions).get()).toMatchObject({
      status: "done",
      externalId: `mail.app:${at}`,
    });
    await executePending(t.db, t.deps);
    expect(t.sent).toHaveLength(1);
  });

  it("stores smtp:<message-id> as external_id when the sender returns one", async () => {
    const t = setup();
    await executePending(t.db, { ...t.deps, send: () => "<abc@careerops.local>" });
    expect(t.db.select().from(actions).get()?.externalId).toBe("smtp:<abc@careerops.local>");
  });

  it("refuses production", async () => {
    const t = setup();
    await expect(
      executePending(t.db, { ...t.deps, env: { ...env, ORCA_DRY_RUN: "0" } }),
    ).rejects.toThrow("produção não autorizada");
    expect(t.sent).toHaveLength(0);
    // anything else stays dry-run
    await executePending(t.db, { ...t.deps, env: { ...env, ORCA_DRY_RUN: "false" } });
    expect(t.sent).toHaveLength(1);
  });

  it("fails without sending when artifacts changed, approval expired, or test email is missing", async () => {
    const a = setup();
    writeFileSync(join(a.v1, "cv.pdf"), "tampered");
    await executePending(a.db, a.deps);
    expect(a.sent).toHaveLength(0);
    expect(a.db.select().from(actions).get()).toMatchObject({
      status: "failed",
      error: "artefatos não conferem com a aprovação",
    });
    expect(a.status()).toBe("action_failed");

    const e = setup();
    await executePending(e.db, { ...e.deps, now: () => new Date("2026-12-07T00:00:00.000Z") });
    expect(e.db.select().from(actions).get()?.error).toBe("aprovação expirada");

    const m = setup();
    await executePending(m.db, { ...m.deps, env: {} });
    expect(m.db.select().from(actions).get()?.error).toBe("ORCA_TEST_EMAIL ausente");
    expect(m.sent).toHaveLength(0);
  });

  it("marks action_failed when the sender throws", async () => {
    const t = setup();
    await executePending(t.db, {
      ...t.deps,
      send: () => {
        throw new Error("Mail fechado");
      },
    });
    expect(t.status()).toBe("action_failed");
    expect(t.db.select().from(actions).get()?.error).toContain("Mail fechado");
  });

  it("passes values to osascript as argv, not inside the script", () => {
    const calls: unknown[][] = [];
    mailAppSender(((...a: unknown[]) => calls.push(a)) as never)({
      to: "a@b.c",
      subject: 's"; do shell script "x',
      body: "b",
      attachment: "/p.pdf",
    });
    const [file, args, opts] = calls[0] as [string, string[], { input: string }];
    expect(file).toBe("osascript");
    expect(args).toEqual(["-", "a@b.c", 's"; do shell script "x', "b", "/p.pdf"]);
    expect(opts.input).not.toContain("do shell script");
  });
});

describe("concurrency", () => {
  it("two overlapping runs send once and do not fail the in-flight action", async () => {
    const t = setup();
    let release = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const slow = {
      ...t.deps,
      send: async (m: MailMessage) => {
        await gate;
        t.sent.push(m);
      },
    };
    const first = executePending(t.db, slow);
    const second = await executePending(t.db, slow);
    release();
    expect(await first).toEqual({ sent: 1, failed: 0 });
    expect(second).toEqual({ sent: 0, failed: 0 });
    expect(t.sent).toHaveLength(1);
    expect(t.db.select().from(actions).get()?.status).toBe("done");
  });
});

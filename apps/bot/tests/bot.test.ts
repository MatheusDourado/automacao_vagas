import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  actions,
  applications,
  approvals,
  createApplication,
  createApproval,
  currentArtifactSet,
  events,
  insertArtifact,
  openDatabase,
  setAssessment,
  transition,
} from "@careerops/db";
import { describe, expect, it } from "vitest";
import { escapeHtml, renderCard } from "../src/card.ts";
import { announceTunnel, type BotDeps, callbackMac, latestTunnelUrl, handleUpdate, notify, prepareRequested, runBot, singleFlight, tunnelDead, unnotifiedApprovals } from "../src/index.ts";

const at = "2026-12-03T12:00:00.000Z";
const KEY = "k".repeat(64);
const CHAT = "42";

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "bot-"));
  const db = openDatabase(join(dir, "s.sqlite"));
  createApplication(db, {
    applicationId: "app-1",
    jobId: "job-1",
    job: { sourceId: "s", externalId: "1", company: "Acme", title: "Backend", url: "https://example.com/1", description: "d" },
    at,
  });
  setAssessment(db, "app-1", 0.8, {
    score: 0.8,
    passes: true,
    blocking: [],
    criteria: [{ name: "stack", weight: 0.2, value: 0.4, justification: "pouca stack", evidenceIds: [] }],
  });
  for (const [v, to] of [[0, "scored"], [1, "drafting"], [2, "pending_approval"]] as const)
    transition(db, { applicationId: "app-1", expectedVersion: v, to, actor: "t", at });
  const v1 = join(dir, "artifacts", "app-1", "v1");
  mkdirSync(v1, { recursive: true });
  writeFileSync(join(v1, "cv.pdf"), "pdf");
  writeFileSync(join(v1, "cv.json"), "{}");
  writeFileSync(join(v1, "email.json"), JSON.stringify({ subject: "Olá", body: "Corpo do e-mail" }));
  insertArtifact(db, { id: "a1", applicationId: "app-1", kind: "cv_pdf", path: join(v1, "cv.pdf"), sha256: "a".repeat(64), generator: {}, at });
  const set = currentArtifactSet(db, "app-1");
  const approval = createApproval(db, {
    id: "ap-1",
    applicationId: "app-1",
    artifactSetHash: set?.hash ?? "",
    nonce: "n1",
    expiresAt: "2026-12-06T12:00:00.000Z",
    at,
  });
  const calls: { method: string; params: Record<string, unknown> }[] = [];
  const deps: BotDeps = {
    db,
    chatId: CHAT,
    hmacKey: KEY,
    now: () => new Date(at),
    log: () => {},
    api: async (method, params = {}) => {
      calls.push({ method, params });
      return [];
    },
  };
  const data = (action: string, id = "ap-1") =>
    `${action}:${id}:${callbackMac(KEY, action, id, approval.nonce, approval.artifactSetHash)}`;
  const click = (d: string, from = 42) => ({
    update_id: 1,
    callback_query: { id: "cb", from: { id: from }, data: d, message: { message_id: 7, chat: { id: from }, text: "msg" } },
  });
  const status = () => db.select().from(applications).get()?.status;
  return { dir, db, deps, calls, data, click, status, v1 };
}
const answers = (calls: { method: string; params: Record<string, unknown> }[]) =>
  calls.filter((c) => c.method === "answerCallbackQuery").map((c) => c.params.text);

describe("bot", () => {
  it("notifies with the CV document and signed buttons within the 64-byte limit", async () => {
    const t = setup();
    expect(unnotifiedApprovals(t.db)).toEqual(["ap-1"]);
    await notify(t.deps, "ap-1");
    expect(unnotifiedApprovals(t.db)).toEqual([]);
    expect(t.calls.map((c) => c.method)).toEqual(["sendDocument", "sendMessage"]);
    const msg = t.calls[1]?.params as { text: string; reply_markup: { inline_keyboard: { text: string; callback_data: string }[][] } };
    expect(msg).toMatchObject({ parse_mode: "HTML" });
    expect(msg.text).toContain("🏢 <b>Acme</b> · <b>Backend</b>");
    expect(msg.text).toContain("<b>Score 0,80</b>");
    expect(msg.text).toContain("Stack principal");
    expect(msg.text).toContain("<b>Olá</b>");
    expect(msg.text).toContain('<a href="https://example.com/1">Abrir vaga</a>');
    expect((t.calls[0]?.params as { caption: string }).caption).toBe("CV — Acme — Backend");
    const buttons = msg.reply_markup.inline_keyboard.flat();
    expect(buttons.map((b) => b.text)).toEqual(["✅ Aprovar", "✏️ Ajustar", "⏰ Depois", "🗑️ Descartar", "✔️ Já me candidatei"]);
    for (const b of buttons) expect(Buffer.byteLength(b.callback_data)).toBeLessThanOrEqual(64);
  });

  it("shows the ATS line when cv.json carries the report", async () => {
    const t = setup();
    writeFileSync(join(t.v1, "cv.json"), JSON.stringify({ ats: { coverage: 0.78, missingTerms: ["kafka", "go"], lang: "en", languageOk: true } }));
    const set = currentArtifactSet(t.db, "app-1");
    t.db.update(approvals).set({ artifactSetHash: set?.hash ?? "" }).run();
    await notify(t.deps, "ap-1");
    expect((t.calls[1]?.params as { text: string }).text).toContain("ATS:</b> 78% palavras-chave · idioma do CV: inglês ✓");
  });

  it("afterApprove runs once per approval, reports to the user and survives errors", async () => {
    const t = setup();
    let n = 0;
    const afterApprove = async () => {
      n++;
      t.db.update(actions).set({ status: "done" }).run();
      return { sent: 1, failed: 0, to: "teste@example.com" };
    };
    await handleUpdate({ ...t.deps, afterApprove }, t.click(t.data("approve")));
    await handleUpdate({ ...t.deps, afterApprove }, t.click(t.data("approve")));
    expect(n).toBe(1);
    const texts = t.calls.filter((c) => c.method === "sendMessage").map((c) => c.params.text);
    expect(texts).toEqual(["📬 Envio de teste concluído para te***@example.com"]);

    const u = setup();
    const afterBoom = async () => {
      throw new Error("boom");
    };
    await handleUpdate({ ...u.deps, afterApprove: afterBoom }, u.click(u.data("approve")));
    expect(u.status()).toBe("approved");
    expect(u.calls.some((c) => c.params.text === "❌ Envio falhou: boom")).toBe(true);
  });

  it("singleFlight never overlaps runs", async () => {
    let active = 0;
    let max = 0;
    const run = singleFlight(async () => {
      max = Math.max(max, ++active);
      await new Promise((r) => setTimeout(r, 10));
      active--;
      return 1;
    });
    await Promise.all([run(), run(), run()]);
    await run();
    expect(max).toBe(1);
  });

  it("approve queues one action; a duplicate callback does not queue another", async () => {
    const t = setup();
    await handleUpdate(t.deps, t.click(t.data("approve")));
    await handleUpdate(t.deps, t.click(t.data("approve")));
    expect(t.status()).toBe("approved");
    const queued = t.db.select().from(actions).all();
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({ idempotencyKey: "ap-1", status: "queued", dryRun: 1 });
    expect(answers(t.calls)).toEqual(["✅ Aprovado — envio de teste em andamento", "Já aprovada."]);
    expect(t.calls.some((c) => c.method === "editMessageReplyMarkup")).toBe(true);
    await handleUpdate(t.deps, t.click(t.data("discard")));
    expect(answers(t.calls).at(-1)).toBe("Já decidida: aprovada.");
    expect(t.status()).toBe("approved");
  });

  it("ignores non-allowlisted senders without touching state", async () => {
    const t = setup();
    await handleUpdate(t.deps, t.click(t.data("approve"), 999));
    await handleUpdate(t.deps, { update_id: 2, message: { chat: { id: 999 }, from: { id: 999 }, text: "/status" } });
    expect(t.calls).toEqual([]);
    expect(t.status()).toBe("pending_approval");
  });

  it("rejects tampered HMAC, changed artifacts, superseded and expired approvals", async () => {
    const t = setup();
    await handleUpdate(t.deps, t.click("approve:ap-1:0000000000"));
    expect(answers(t.calls).at(-1)).toBe("Botão inválido ou adulterado.");
    writeFileSync(join(t.v1, "cv.pdf"), "tampered");
    await handleUpdate(t.deps, t.click(t.data("approve")));
    expect(answers(t.calls).at(-1)).toBe("Os artefatos mudaram; aprovação inválida.");
    expect(t.status()).toBe("pending_approval");
    expect(t.db.select().from(actions).all()).toHaveLength(0);

    const e = setup();
    await handleUpdate({ ...e.deps, now: () => new Date("2026-12-07T00:00:00.000Z") }, e.click(e.data("approve")));
    expect(answers(e.calls).at(-1)).toBe("Aprovação expirada.");
    expect(e.status()).toBe("pending_approval");

    const s = setup();
    createApproval(s.db, { id: "ap-2", applicationId: "app-1", artifactSetHash: "x", nonce: "n2", expiresAt: "2026-12-06T12:00:00.000Z", at });
    await handleUpdate(s.deps, s.click(s.data("approve")));
    expect(answers(s.calls).at(-1)).toBe("Aprovação substituída por uma versão mais nova.");
  });

  it("discard rejects, snooze snoozes, adjust stores the next text as a revision note", async () => {
    const d = setup();
    await handleUpdate(d.deps, d.click(d.data("discard")));
    expect(d.status()).toBe("discarded");
    expect(d.db.select().from(approvals).get()?.status).toBe("rejected");

    const s = setup();
    await handleUpdate(s.deps, s.click(s.data("snooze")));
    expect(s.status()).toBe("snoozed");

    const a = setup();
    await handleUpdate(a.deps, a.click(a.data("adjust")));
    expect(a.status()).toBe("pending_approval");
    await handleUpdate(a.deps, { update_id: 3, message: { chat: { id: 42 }, from: { id: 42 }, text: "mais foco em Node" } });
    expect(a.status()).toBe("drafting");
    expect(a.db.select().from(events).all().at(-1)?.detail).toBe("revisão: mais foco em Node");
  });

  it("answers /status with the funnel and persists the polling offset", async () => {
    const t = setup();
    await handleUpdate(t.deps, { update_id: 2, message: { chat: { id: 42 }, from: { id: 42 }, text: "/status" } });
    expect((t.calls[0]?.params as { text: string }).text).toBe("📊 <b>Funil de candidaturas</b>\n⏳ Aguardando aprovação: <b>1</b>");
    const ac = new AbortController();
    let polls = 0;
    const deps: BotDeps = {
      ...t.deps,
      api: async (method) => {
        if (method !== "getUpdates") return [];
        if (polls++ > 0) ac.abort();
        return polls === 1 ? [{ update_id: 10, message: { chat: { id: 1 }, from: { id: 1 }, text: "x" } }] : [];
      },
    };
    await runBot(deps, ac.signal, 0);
    const resumed: unknown[] = [];
    const ac2 = new AbortController();
    await runBot({ ...t.deps, api: async (m, p) => (resumed.push(p), ac2.abort(), []) }, ac2.signal, 0);
    expect((resumed[0] as { offset: number }).offset).toBe(11);
  });
});

describe("tunnel watcher", () => {
  it("picks the latest trycloudflare URL and announces once per change", async () => {
    expect(latestTunnelUrl("x https://old-one.trycloudflare.com y\nhttps://new-two.trycloudflare.com |")).toBe("https://new-two.trycloudflare.com");
    expect(latestTunnelUrl("nada")).toBeUndefined();
    const t = setup();
    let url: string | undefined;
    const deps = { ...t.deps, tunnelUrl: () => url };
    const texts = () => t.calls.filter((c) => c.method === "sendMessage").map((c) => (c.params as { text: string }).text);
    await announceTunnel(deps);
    expect(texts()).toEqual([]);
    url = "https://a-b.trycloudflare.com";
    await announceTunnel(deps);
    await announceTunnel(deps);
    expect(texts()).toEqual(["🔗 Novo endereço do CareerOps: https://a-b.trycloudflare.com — reinstale o app se ele parar de abrir."]);
    url = "https://c-d.trycloudflare.com";
    await announceTunnel(deps);
    expect(texts()).toHaveLength(2);
  });
});

describe("card", () => {
  const base = {
    company: "Acme",
    title: "Dev",
    url: "https://x.io/?a=1&b=2",
    sourceId: "gupy",
    facts: { workMode: "hybrid" as const, location: "São Paulo", seniority: "senior" as const },
    score: 0.85,
    cutoff: 0.75,
    criteria: [{ name: "required", value: 1 }, { name: "stack", value: 0.4 }],
    gaps: ["stack"],
    ats: { coverage: 1, lang: "en", languageOk: true },
    email: { subject: "Oi", body: "corpo" },
  };
  it("escapes HTML", () => {
    expect(escapeHtml(`<script>&"`)).toBe("&lt;script&gt;&amp;&quot;");
    const t = renderCard({ ...base, title: "<script>alert(1)</script> & \"x\"", company: "A&B" });
    expect(t).not.toContain("<script>");
    expect(t).toContain("&lt;script&gt;");
    expect(t).toContain("A&amp;B");
    expect(t).toContain("a=1&amp;b=2");
  });
  it("renders Portuguese labels, score, ATS and link", () => {
    const t = renderCard(base);
    for (const s of ["Requisitos obrigatórios", "▰▰▰▰▰", "Híbrido – São Paulo", "Sênior", "Score 0,85", "acima do corte (0,75)", "100% palavras-chave", "inglês ✓", "Lacunas:</b> Stack principal", "Abrir vaga"])
      expect(t).toContain(s);
    expect(renderCard({ ...base, gaps: [] })).toContain("nenhuma");
  });
  it("shows which provider generated the draft", () => {
    expect(renderCard({ ...base, generator: { provider: "codex" } })).toContain("🤖 gerado por Codex");
    expect(renderCard({ ...base, generator: { provider: "claude", fallback: true } })).toContain("Claude (fallback)");
    expect(renderCard(base)).not.toContain("🤖");
  });
  it("caps length at 4096 even with entity-heavy bodies", () => {
    const t = renderCard({ ...base, email: { subject: "S", body: "<&>".repeat(5000) } });
    expect(t.length).toBeLessThanOrEqual(4096);
    expect(t).toContain("…</blockquote>");
    expect(t).not.toMatch(/&(?!amp;|lt;|gt;|quot;)/);
  });
});

describe("manual apply and requested drafts", () => {
  it("applied callback records submitted_manually from pending_approval, is idempotent, HMAC-checked", async () => {
    const t = setup();
    await handleUpdate(t.deps, t.click("applied:ap-1:0000000000"));
    expect(t.status()).toBe("pending_approval");
    await handleUpdate(t.deps, t.click(t.data("applied")));
    await handleUpdate(t.deps, t.click(t.data("applied")));
    expect(t.status()).toBe("submitted_manually");
    const ev = t.db.select().from(events).all().filter((e) => e.to === "submitted_manually");
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ actor: "bot", detail: "candidatura feita na plataforma" });
    expect(answers(t.calls)).toEqual(["Botão inválido ou adulterado.", "✔️ Candidatura registrada", "✔️ Candidatura registrada"]);
  });

  it("applied works after sending; approve keeps the button on the card", async () => {
    const t = setup();
    await handleUpdate(t.deps, t.click(t.data("approve")));
    const kb = (t.calls.find((c) => c.method === "editMessageReplyMarkup")?.params as { reply_markup: { inline_keyboard: { text: string }[][] } }).reply_markup.inline_keyboard;
    expect(kb[1]?.[0]?.text).toBe("✔️ Já me candidatei");
    for (const to of ["sending", "sent"] as const)
      transition(t.db, { applicationId: "app-1", expectedVersion: t.db.select().from(applications).get()?.version ?? 0, to, actor: "t", at });
    await handleUpdate(t.deps, t.click(t.data("applied")));
    expect(t.status()).toBe("submitted_manually");
  });

  it("sweep drafts a requested application once: ack, draft, card; failure reports the reason", async () => {
    const t = setup();
    transition(t.db, { applicationId: "app-1", expectedVersion: 3, to: "drafting", actor: "painel", at });
    t.db.update(approvals).set({ status: "superseded" }).run(); // old approval is not re-notified
    let drafts = 0;
    const draft = async () => {
      drafts++;
      transition(t.db, { applicationId: "app-1", expectedVersion: 4, to: "pending_approval", actor: "draft", at });
      t.db.update(approvals).set({ status: "pending" }).run();
      return { ok: true } as const;
    };
    expect(await prepareRequested(t.deps, draft)).toBe(1);
    expect(await prepareRequested(t.deps, draft)).toBe(0);
    expect(drafts).toBe(1);
    const texts = t.calls.filter((c) => c.method === "sendMessage").map((c) => c.params.text as string);
    expect(texts[0]).toBe("⏳ Preparando candidatura: Acme · Backend");
    expect(t.calls.map((c) => c.method)).toEqual(["sendMessage", "sendDocument", "sendMessage"]);

    const f = setup();
    transition(f.db, { applicationId: "app-1", expectedVersion: 3, to: "drafting", actor: "painel", at });
    await prepareRequested(f.deps, async () => ({ ok: false, error: "idioma <x>" }));
    expect(f.calls.at(-1)?.params.text).toBe("❌ Não consegui preparar: idioma &lt;x&gt;");
    const busy = setup();
    transition(busy.db, { applicationId: "app-1", expectedVersion: 3, to: "drafting", actor: "painel", at });
    expect(await prepareRequested(busy.deps, async () => ({ ok: false, error: "x", busy: true }), () => true)).toBe(0);
    expect(busy.calls).toEqual([]);
  });
});


describe("tunnelDead", () => {
  const url = "INF |  https://a-b-c.trycloudflare.com  |";
  it("is dead only when 'Tunnel not found' comes after the last URL", () => {
    expect(tunnelDead(`${url}\nERR Unauthorized: Tunnel not found`)).toBe(true);
    expect(tunnelDead(`ERR Tunnel not found\n${url}\nINF Registered`)).toBe(false);
    expect(tunnelDead(url)).toBe(false);
    expect(tunnelDead("")).toBe(false);
  });
});

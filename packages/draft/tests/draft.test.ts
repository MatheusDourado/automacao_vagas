import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { masterProfileSchema } from "@careerops/contracts";
import {
  applications,
  approvals,
  artifacts,
  createApplication,
  currentArtifactSet,
  events,
  openDatabase,
  transition,
} from "@careerops/db";
import { type Llm, tailoredCvSchema } from "@careerops/writer";
import { describe, expect, it } from "vitest";
import { DRAFT_BUSY, draftApplication } from "../src/index.ts";

const have = existsSync("/opt/homebrew/bin/typst") && existsSync("/opt/homebrew/bin/pdftotext");
const profile = masterProfileSchema.parse(
  JSON.parse(
    readFileSync(new URL("../../../config/master_profile.example.json", import.meta.url), "utf8"),
  ),
);
const cv = {
  summary: "Engenheira de software com foco em desempenho.",
  experiences: [
    {
      experienceId: "exp-empresa-fake-2022",
      bullets: [
        {
          text: "Reduzi a latencia da API em 40% para 150 mil usuarios ativos",
          evidenceIds: ["ach-fake-latencia"],
          metricsUsed: ["40%", "150 mil"],
        },
      ],
    },
  ],
  skills: ["typescript"],
  keywordsCovered: [],
  gaps: [],
};
const email = {
  subject: "Candidatura – Backend – Pessoa Exemplo",
  body: "Olá, reduzi a latência da API em 40% na Empresa Fake. Vamos conversar?",
  evidenceIds: ["ach-fake-latencia"],
};
const llm: Llm = async (schema) => ((schema as unknown) === tailoredCvSchema ? cv : email) as never;
const at = "2026-12-03T12:00:00.000Z";

function setup(description = "Build APIs.") {
  const dir = mkdtempSync(join(tmpdir(), "draft-"));
  const db = openDatabase(join(dir, "s.sqlite"));
  const job = {
    sourceId: "s",
    externalId: "1",
    company: "Acme",
    title: "Backend",
    url: "https://example.com/1",
    description,
  };
  createApplication(db, { applicationId: "app-1", jobId: "job-1", job, at });
  transition(db, { applicationId: "app-1", expectedVersion: 0, to: "scored", actor: "t", at });
  return { dir, db };
}
const status = (db: ReturnType<typeof setup>["db"]) => db.select().from(applications).get()?.status;

describe.skipIf(!have)("draftApplication", () => {
  it("drafts artifacts, hash and approval; a redraft supersedes the old approval", async () => {
    const { dir, db } = setup();
    const r = await draftApplication(db, "app-1", {
      llm,
      profile,
      dataRoot: dir,
      now: () => new Date(at),
    });
    expect(r).toMatchObject({ ok: true, fidelity: { cv: 0, email: 0 } });
    expect(status(db)).toBe("pending_approval");
    expect(
      db
        .select()
        .from(artifacts)
        .all()
        .map((a) => a.kind)
        .sort(),
    ).toEqual(["cv_json", "cv_pdf", "email"]);
    const [first] = db.select().from(approvals).all();
    expect(first?.artifactSetHash).toBe(currentArtifactSet(db, "app-1")?.hash);
    expect(first && Date.parse(first.expiresAt) - Date.parse(first.createdAt)).toBe(72 * 3600_000);

    const t = transition(db, {
      applicationId: "app-1",
      expectedVersion: 3,
      to: "drafting",
      actor: "bot",
      at,
    });
    expect(t.ok).toBe(true);
    await draftApplication(db, "app-1", { llm, profile, dataRoot: dir, now: () => new Date(at) });
    const all = db.select().from(approvals).all();
    expect(all.map((a) => a.status).sort()).toEqual(["pending", "superseded"]);
    expect(currentArtifactSet(db, "app-1")?.dir).toMatch(/v2$/);
  });

  it("moves to draft_failed with the error as event detail", async () => {
    const { dir, db } = setup();
    const bad: Llm = async () => {
      throw new Error("llm indisponível");
    };
    const r = await draftApplication(db, "app-1", { llm: bad, profile, dataRoot: dir });
    expect(r).toEqual({ ok: false, error: "llm indisponível" });
    expect(status(db)).toBe("draft_failed");
    expect(db.select().from(events).all().at(-1)?.detail).toBe("llm indisponível");
  });

  const enJob =
    "We are hiring a backend engineer. You will join our team with the experience to build APIs and kafka services.";
  const enCv = {
    ...cv,
    summary: "Software engineer focused on the performance of APIs and the team services.",
  };
  const enLlm =
    (c: object): Llm =>
    async (schema) =>
      ((schema as unknown) === tailoredCvSchema ? c : email) as never;

  it("renders an English job in English, stores the ATS report in cv.json", async () => {
    const { dir, db } = setup(enJob);
    const r = await draftApplication(db, "app-1", { llm: enLlm(enCv), profile, dataRoot: dir });
    expect(r.ok).toBe(true);
    const json = JSON.parse(
      readFileSync(currentArtifactSet(db, "app-1")?.paths.json ?? "", "utf8"),
    );
    expect(json).toMatchObject({
      lang: "en",
      labels: { summary: "Summary" },
      ats: { lang: "en", languageOk: true },
    });
    expect(json.ats.missingTerms).toContain("kafka");
  });

  it("records the generator (provider) in artifacts and cv.json", async () => {
    const { dir, db } = setup(enJob);
    const generator = () => ({ provider: "codex", model: "default", fallback: false });
    await draftApplication(db, "app-1", { llm: enLlm(enCv), profile, dataRoot: dir, generator });
    expect(
      db
        .select()
        .from(artifacts)
        .all()
        .every((a) => (a.generator as { provider: string }).provider === "codex"),
    ).toBe(true);
    const json = JSON.parse(
      readFileSync(currentArtifactSet(db, "app-1")?.paths.json ?? "", "utf8"),
    );
    expect(json.generator.provider).toBe("codex");
  });

  it("fails the draft when an English job gets Portuguese text", async () => {
    const { dir, db } = setup(enJob);
    const ptCv = {
      ...cv,
      summary: "Engenheira de software para os times de que precisam de uma API com foco em dados",
    };
    const r = await draftApplication(db, "app-1", { llm: enLlm(ptCv), profile, dataRoot: dir });
    expect(r).toMatchObject({ ok: false });
    expect(r.ok === false && r.error).toContain("idioma inconsistente");
    expect(status(db)).toBe("draft_failed");
  });
});

describe("draft claim", () => {
  const drafting = () => {
    const dir = mkdtempSync(join(tmpdir(), "claim-"));
    const db = openDatabase(join(dir, "s.sqlite"));
    createApplication(db, {
      applicationId: "app-1",
      jobId: "job-1",
      job: {
        sourceId: "s",
        externalId: "1",
        company: "Acme",
        title: "Backend",
        url: "https://example.com/1",
        description: "d",
      },
      at,
    });
    for (const [v, to] of [
      [0, "scored"],
      [1, "drafting"],
    ] as const)
      transition(db, { applicationId: "app-1", expectedVersion: v, to, actor: "painel", at });
    return { db, dir };
  };
  const base = (llm: Llm, now: Date) => ({ llm, profile, dataRoot: tmpdir(), now: () => now });

  it("a second run does not draft while a fresh claim exists; a stale claim is taken over", async () => {
    const { db } = drafting();
    let calls = 0;
    const llmFail: Llm = async () => {
      calls++;
      throw new Error("sem llm");
    };
    // another run just claimed it: status stays drafting, last event is a fresh draft claim
    transition(db, {
      applicationId: "app-1",
      expectedVersion: 2,
      to: "drafting",
      actor: "draft",
      at,
      detail: "rascunho iniciado",
    });
    expect(await draftApplication(db, "app-1", base(llmFail, new Date(at)))).toEqual({
      ok: false,
      error: DRAFT_BUSY,
    });
    expect(calls).toBe(0);
    expect(db.select().from(applications).get()?.status).toBe("drafting");
    const later = new Date(Date.parse(at) + 20 * 60_000);
    expect(await draftApplication(db, "app-1", base(llmFail, later))).toEqual({
      ok: false,
      error: "sem llm",
    });
    expect(calls).toBe(1);
  });
});

import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { masterProfileSchema } from "@careerops/contracts";
import type { TailoredCv } from "@careerops/writer";
import { describe, expect, it } from "vitest";
import { atsReport, checkPdf, readPdfText, renderCv, translateTitle } from "../src/index.ts";

const have = existsSync("/opt/homebrew/bin/typst") && existsSync("/opt/homebrew/bin/pdftotext");
if (!have) console.warn("SKIP cv tests: typst/pdftotext not found in /opt/homebrew/bin");

const profile = masterProfileSchema.parse(
  JSON.parse(
    readFileSync(new URL("../../../config/master_profile.example.json", import.meta.url), "utf8"),
  ),
);
const bullet = (text: string) => ({ text, evidenceIds: ["ach-fake-latencia"], metricsUsed: [] });
const tailored: TailoredCv = {
  summary: "Engenheira de software focada em desempenho de APIs.",
  experiences: [
    {
      experienceId: "exp-empresa-fake-2022",
      bullets: [
        bullet("Reduzi a latencia da API em 40% para 150 mil usuarios ativos"),
        bullet("Automatizei a publicacao com 200 testes automatizados"),
      ],
    },
  ],
  skills: ["typescript", "react"],
  keywordsCovered: [],
  gaps: [],
};

describe.skipIf(!have)("cv", () => {
  const out = mkdtempSync(join(tmpdir(), "cv-"));
  it("renders json + pdf and the text check passes", () => {
    const r = renderCv(profile, tailored, out);
    expect(r.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(existsSync(r.jsonPath)).toBe(true);
    expect(() => checkPdf(r.pdfPath, tailored)).not.toThrow();
  });
  it("fails on a missing bullet and on wrong order", () => {
    const { pdfPath } = renderCv(profile, tailored, out);
    const [a, b] = tailored.experiences[0]?.bullets ?? [];
    const swap = {
      ...tailored,
      experiences: [{ experienceId: "exp-empresa-fake-2022", bullets: [b, a] }],
    } as TailoredCv;
    expect(() => checkPdf(pdfPath, swap)).toThrow("fora de ordem");
    expect(() =>
      checkPdf(pdfPath, {
        ...tailored,
        experiences: [{ experienceId: "exp-empresa-fake-2022", bullets: [bullet("inexistente")] }],
      }),
    ).toThrow();
  });
  it("tolerates a line wrap inside a slash-separated token", () => {
    const wrapped = {
      ...tailored,
      experiences: [
        {
          experienceId: "exp-empresa-fake-2022",
          bullets: [
            bullet(Array.from({ length: 30 }, (_, i) => `modulo${i}/servico${i}`).join("/")),
          ],
        },
      ],
    };
    const { pdfPath } = renderCv(profile, wrapped, out);
    expect(() => checkPdf(pdfPath, wrapped)).not.toThrow();
  });
  it("rejects more than two pages", () => {
    const long = {
      ...tailored,
      experiences: [
        {
          experienceId: "exp-empresa-fake-2022",
          bullets: Array.from({ length: 120 }, (_, i) =>
            bullet(`Entrega numero ${i} com descricao longa de resultado`),
          ),
        },
      ],
    };
    const { pdfPath } = renderCv(profile, long, out);
    expect(() => checkPdf(pdfPath, long)).toThrow("páginas");
  });
  it("renders only English labels and titles for lang=en", () => {
    const p = {
      ...profile,
      experiences: profile.experiences.map((e) => ({
        ...e,
        title: "Desenvolvedor Full Stack Sênior",
        end: null,
      })),
      education: profile.education.map((e) => ({
        ...e,
        degree: "Tecnólogo",
        degreeEn: "Associate degree",
      })),
    };
    const { pdfPath } = renderCv(p, tailored, out, "en");
    const text = readPdfText(pdfPath);
    for (const l of [
      "SUMMARY",
      "EXPERIENCE",
      "SKILLS",
      "EDUCATION",
      "Senior Full Stack Developer",
      "present",
      "Associate degree",
    ])
      expect(text).toContain(l);
    for (const l of [
      "RESUMO",
      "EXPERIÊNCIA",
      "COMPETÊNCIAS",
      "FORMAÇÃO",
      "atual",
      "Desenvolvedor",
      "Tecnólogo",
    ])
      expect(text).not.toContain(l);
  });
  it("renders Portuguese labels for lang=pt", () => {
    const text = readPdfText(renderCv(profile, tailored, out, "pt").pdfPath);
    for (const l of ["RESUMO", "EXPERIÊNCIA", "COMPETÊNCIAS", "FORMAÇÃO"])
      expect(text).toContain(l);
    expect(text).not.toContain("SUMMARY");
  });
});

describe("translateTitle", () => {
  it.each([
    ["Desenvolvedor Full Stack Sênior", "Senior Full Stack Developer"],
    ["Analista e Desenvolvedor Full Stack", "Full Stack Analyst and Developer"],
    ["Desenvolvedor Node", "Node Developer"],
    ["Engenheiro de Software Pleno", "Mid-level Software Engineer"],
    ["Desenvolvedor Mobile", "Mobile Developer"],
    ["Gerente de Produto", "Gerente de Produto"],
    ["Desenvolvedor Freelancer", "Desenvolvedor Freelancer"],
  ])("%s -> %s", (a, b) => expect(translateTitle(a)).toBe(b));
});

describe("atsReport", () => {
  const job = "We need kafka, go and typescript experience";
  const good = "SUMMARY EXPERIENCE SKILLS EDUCATION typescript";
  it("measures keyword coverage and lists missing terms", () => {
    const r = atsReport(good, job, tailored, "en");
    expect(new Set(r.missingTerms)).toEqual(new Set(["kafka", "go"]));
    expect(r.coverage).toBeCloseTo(0.33, 2);
    expect(r.headingsMissing).toEqual([]);
  });
  it("flags missing headings and other-language labels", () => {
    expect(atsReport("SUMMARY SKILLS", job, tailored, "en").headingsMissing).toEqual([
      "Experience",
      "Education",
    ]);
    const r = atsReport(`${good} RESUMO`, job, tailored, "en");
    expect(r.languageOk).toBe(false);
  });
  it("flags generated text that mixes languages", () => {
    const mixed = {
      ...tailored,
      summary: "Engenheira de software para os times de que precisam de uma API com foco em dados",
    };
    expect(atsReport(good, job, mixed, "en").languageOk).toBe(false);
    expect(atsReport("RESUMO EXPERIÊNCIA COMPETÊNCIAS FORMAÇÃO", job, mixed, "pt").languageOk).toBe(
      true,
    );
  });
});

describe("atsReport header", () => {
  it("ignores keywords that only appear in the contact header", () => {
    const pdf = "Pessoa Valparaíso de Goiás/GO SUMMARY EXPERIENCE SKILLS EDUCATION typescript";
    const r = atsReport(pdf, "We need go and typescript", tailored, "en");
    expect(r.missingTerms).toEqual(["go"]);
  });
});

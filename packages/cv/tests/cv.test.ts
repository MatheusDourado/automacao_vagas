import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { masterProfileSchema } from "@careerops/contracts";
import type { TailoredCv } from "@careerops/writer";
import { describe, expect, it } from "vitest";
import { checkPdf, renderCv } from "../src/index.ts";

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
});

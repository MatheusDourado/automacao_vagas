import { readFileSync } from "node:fs";
import { masterProfileSchema } from "@careerops/contracts";
import { describe, expect, it } from "vitest";
import { assessFit, preferencesSchema } from "../src/index.ts";

const read = (name: string) =>
  JSON.parse(readFileSync(new URL(`../../../config/${name}`, import.meta.url), "utf8"));
const profile = masterProfileSchema.parse(read("master_profile.example.json"));
const prefs = preferencesSchema.parse(read("preferences.example.json"));

const strong = {
  facts: { seniority: "senior" as const, workMode: "remote" as const, mainStack: "typescript" },
  job: {
    title: "Senior TypeScript Engineer",
    description: "Build React apps and APIs in TypeScript, reduce latency for many users.",
  },
};
const weak = {
  facts: {
    seniority: "staff" as const,
    workMode: "onsite" as const,
    location: "Outra Cidade",
    mainStack: "java",
  },
  job: {
    title: "Staff Java Engineer",
    description: "Spring, Kafka, Kubernetes and AWS on payments platforms.",
  },
};

describe("assessFit", () => {
  it("passes a strong match with cited evidence and explanations", () => {
    const r = assessFit(strong.facts, profile, prefs, strong.job);
    expect(r.score).toBeGreaterThanOrEqual(0.75);
    expect(r.passes).toBe(true);
    expect(r.blocking).toEqual([]);
    expect(r.criteria.map((k) => k.name)).toEqual([
      "required",
      "stack",
      "seniority",
      "domain",
      "niceToHave",
      "preferences",
    ]);
    const required = r.criteria[0];
    expect(required?.evidenceIds).toContain("exp-empresa-fake-2022");
    for (const k of r.criteria) {
      expect(k.justification.length).toBeGreaterThan(0);
      expect(k.justification.length).toBeLessThanOrEqual(200);
      expect(k.value).toBeGreaterThanOrEqual(0);
      expect(k.value).toBeLessThanOrEqual(1);
    }
  });

  it("fails a weak match and says what is missing", () => {
    const r = assessFit(weak.facts, profile, prefs, weak.job);
    expect(r.score).toBeLessThan(0.75);
    expect(r.passes).toBe(false);
    expect(r.criteria[0]?.justification).toMatch(/faltam: .*java/);
  });

  it("does not pass a posting with no recognised technology", () => {
    const r = assessFit({ seniority: "senior", workMode: "remote" }, profile, prefs, {
      title: "Sales Manager",
      description: "Lead customer success and retention.",
    });
    expect(r.passes).toBe(false);
  });

  it("does not pass a posting with a single matching term", () => {
    const r = assessFit({ seniority: "senior", workMode: "remote" }, profile, prefs, {
      title: "Designer",
      description: "Design in TypeScript.",
    });
    expect(r.passes).toBe(false);
  });

  it("is deterministic and tolerates empty facts", () => {
    expect(assessFit(strong.facts, profile, prefs, strong.job)).toEqual(
      assessFit(strong.facts, profile, prefs, strong.job),
    );
    expect(assessFit({}, profile, prefs).score).toBeGreaterThan(0);
  });
});

describe("role gate", () => {
  it("blocks a job whose title is outside the target roles even with tech overlap", () => {
    const r = assessFit(strong.facts, profile, prefs, {
      title: "Senior Product Designer",
      description: strong.job.description,
    });
    expect(r.blocking).toEqual(["cargo fora das funções-alvo"]);
    expect(r.passes).toBe(false);
  });
});

describe("entry-level gate", () => {
  it.each([
    "Desenvolvedor Júnior",
    "Estágio em Desenvolvimento",
    "Software Engineer Intern",
    "Dev Jr. React",
  ])("blocks %s", (title) => {
    const r = assessFit(strong.facts, profile, prefs, {
      title,
      description: strong.job.description,
    });
    expect(r.blocking).toContain("cargo de entrada");
  });
});

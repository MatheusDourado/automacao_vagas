import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { evidenceIndex, masterProfileSchema } from "../src/index.ts";

const example = JSON.parse(
  readFileSync(new URL("../../../config/master_profile.example.json", import.meta.url), "utf8"),
);
const clone = () => structuredClone(example);

/** Paths of the issues raised for a mutated copy of the example. */
const issuePaths = (mutate: (p: typeof example) => void): string[] => {
  const p = clone();
  mutate(p);
  const r = masterProfileSchema.safeParse(p);
  expect(r.success).toBe(false);
  return r.success ? [] : r.error.issues.map((i) => i.path.join("."));
};

describe("masterProfileSchema", () => {
  it("accepts the synthetic example", () => {
    expect(masterProfileSchema.safeParse(example).success).toBe(true);
  });

  it("accepts the optional English variants", () => {
    const p = clone();
    Object.assign(p.experiences[0], { titleEn: "Engineer", companyEn: "Self-employed" });
    Object.assign(p.education[0], { degreeEn: "BSc", institutionEn: "Univ" });
    expect(masterProfileSchema.safeParse(p).success).toBe(true);
  });

  it("rejects unknown keys (strict)", () => {
    expect(masterProfileSchema.safeParse({ ...clone(), preferences: {} }).success).toBe(false);
  });

  it("rejects malformed ids", () => {
    expect(issuePaths((p) => (p.projects[0].id = "Proj_1"))).toContain("projects.0.id");
  });

  it("rejects ids repeated across sections", () => {
    expect(issuePaths((p) => (p.education[0].id = p.experiences[0].achievements[0].id))).toContain(
      "education.0.id",
    );
  });

  it("rejects end before start and bad month formats", () => {
    expect(issuePaths((p) => (p.education[0].end = "2013-12"))).toContain("education.0.end");
    expect(issuePaths((p) => (p.experiences[0].start = "2022-13"))).toContain(
      "experiences.0.start",
    );
  });

  it("rejects a metric value that is not literally in the text", () => {
    expect(
      issuePaths((p) => (p.experiences[0].achievements[0].metrics[0].value = "99%")),
    ).toContain("experiences.0.achievements.0.metrics.0.value");
    expect(issuePaths((p) => (p.projects[0].metrics[0].value = "999"))).toContain(
      "projects.0.metrics.0.value",
    );
  });

  it("rejects uppercase skill keys, negative years and unknown levels", () => {
    expect(issuePaths((p) => (p.skills.TypeScript = { years: 1, level: "expert" }))).toContain(
      "skills.TypeScript",
    );
    expect(issuePaths((p) => (p.skills.react.years = -1))).toContain("skills.react.years");
    expect(issuePaths((p) => (p.skills.react.level = "guru"))).toContain("skills.react.level");
  });
});

describe("evidenceIndex", () => {
  it("indexes every citable item by id", () => {
    const index = evidenceIndex(masterProfileSchema.parse(example));
    expect([...index.keys()].sort()).toEqual([
      "ach-fake-latencia",
      "edu-universidade-fake",
      "exp-empresa-fake-2022",
      "proj-exemplo-cli",
    ]);
    expect(index.get("ach-fake-latencia")?.text).toContain("40%");
    expect(index.get("exp-empresa-fake-2022")?.text).toBe(
      "Engenheira de Software Senior @ Empresa Fake (2022-03–atual)",
    );
    expect(index.get("edu-universidade-fake")?.text).toContain("Universidade Fake");
  });
});

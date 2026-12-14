import { describe, expect, it } from "vitest";
import { evaluateFilters, preferencesSchema } from "../src/index.ts";

const prefs = preferencesSchema.parse({
  acceptedSeniorities: ["pleno", "senior", "lead"],
  workModes: { hybridLocations: ["Sao Paulo"], onsiteLocations: ["Cidade Presencial"] },
  acceptedStacks: ["TypeScript", "Kotlin"],
  blocklist: ["Blocked Corp"],
  salaryFloor: {
    currency: "XXX",
    period: "month",
    pj: { remote: 1000, hybrid: 1200, onsite: 1500 },
    seniorMultiplier: 1.5,
    cltDivisor: 2,
  },
});
const now = new Date("2026-06-30T00:00:00.000Z");
const job = {
  sourceId: "s",
  externalId: "1",
  company: "Example",
  title: "Engineer",
  url: "https://example.com/1",
  description: "Build things.",
};
const run = (facts: object, j: object = job) => evaluateFilters(j, facts, prefs, now);
const codes = (facts: object, j: object = job) => {
  const r = run(facts, j);
  if (r.status !== "evaluated") throw new Error("expected evaluated");
  return r.reasons.map((x) => x.code);
};

describe("eliminatory filters", () => {
  it("passes with no facts (missing data never eliminates)", () => {
    expect(run({})).toEqual({ status: "evaluated", pass: true, reasons: [] });
  });

  it("rejects seniority outside the list; unknown counts as absent", () => {
    expect(codes({ seniority: "junior" })).toEqual(["seniority_not_accepted"]);
    expect(codes({ seniority: "staff" })).toEqual(["seniority_not_accepted"]);
    expect(codes({ seniority: "senior" })).toEqual([]);
    expect(codes({ seniority: "unknown" })).toEqual([]);
  });

  it("accepts onsite only in listed locations; unknown location is kept", () => {
    expect(codes({ workMode: "onsite", location: "Cidade Presencial, XX" })).toEqual([]);
    expect(codes({ workMode: "onsite", location: "Elsewhere" })).toEqual([
      "work_mode_not_accepted",
    ]);
    expect(codes({ workMode: "onsite" })).toEqual([]);
  });

  it("rejects remote when remote is disabled", () => {
    const noRemote = { ...prefs, workModes: { ...prefs.workModes, remote: false } };
    expect(evaluateFilters(job, { workMode: "remote" }, noRemote, now)).toMatchObject({
      pass: false,
    });
  });

  it("accepts hybrid only in listed locations, ignoring case and accents", () => {
    expect(codes({ workMode: "hybrid", location: "  SÃO  paulo " })).toEqual([]);
    expect(codes({ workMode: "hybrid", location: "São Paulo, SP, Brazil" })).toEqual([]);
    expect(codes({ workMode: "hybrid", location: "Elsewhere, XX" })).toEqual([
      "work_mode_not_accepted",
    ]);
    expect(codes({ workMode: "hybrid" })).toEqual([]);
  });

  it("rejects stack outside the set, normalized", () => {
    expect(codes({ mainStack: "cobol" })).toEqual(["stack_not_accepted"]);
    expect(codes({ mainStack: " typescript" })).toEqual([]);
  });

  it("rejects blocklisted company, normalized", () => {
    expect(codes({}, { ...job, company: "BLOCKED  corp" })).toEqual(["company_blocklisted"]);
  });

  it("compares max salary to the floor; equal passes; yearly is converted", () => {
    const sal = (amount: number, period = "month", currency = "XXX") => ({
      contractType: "pj",
      salaryMax: { amount, currency, period },
    });
    expect(codes(sal(999))).toEqual(["salary_below_floor"]);
    expect(codes(sal(1000))).toEqual([]);
    expect(codes(sal(11_999, "year"))).toEqual(["salary_below_floor"]);
    expect(codes(sal(12_000, "year"))).toEqual([]);
    expect(codes(sal(1, "month", "YYY"))).toEqual([]);
  });

  it.each([
    ["pj pleno remote", { contractType: "pj", seniority: "pleno", workMode: "remote" }, 1000],
    ["pj pleno hybrid", { contractType: "pj", seniority: "pleno", workMode: "hybrid" }, 1200],
    ["pj pleno onsite", { contractType: "pj", seniority: "pleno", workMode: "onsite" }, 1500],
    ["pj senior remote", { contractType: "pj", seniority: "senior", workMode: "remote" }, 1500],
    [
      "pj lead remote uses senior",
      { contractType: "pj", seniority: "lead", workMode: "remote" },
      1500,
    ],
    ["clt pleno remote", { contractType: "clt", seniority: "pleno", workMode: "remote" }, 500],
    ["clt senior remote", { contractType: "clt", seniority: "senior", workMode: "remote" }, 750],
    [
      "unknown contract uses clt",
      { contractType: "unknown", seniority: "pleno", workMode: "remote" },
      500,
    ],
    ["absent contract uses clt", { seniority: "pleno", workMode: "hybrid" }, 600],
    ["unknown workMode uses min", { contractType: "pj", seniority: "pleno" }, 1000],
    [
      "unknown seniority uses pleno",
      { contractType: "pj", seniority: "unknown", workMode: "hybrid" },
      1200,
    ],
  ])("salary floor: %s", (_name, facts, floor) => {
    const base = { ...facts, location: "Cidade Presencial Sao Paulo" };
    const sal = (amount: number) => ({
      ...base,
      salaryMax: { amount, currency: "XXX", period: "month" },
    });
    expect(codes(sal(floor))).toEqual([]);
    expect(codes(sal(floor - 1))).toContain("salary_below_floor");
  });

  it("divides a yearly floor table by 12", () => {
    const yearly = preferencesSchema.parse({
      ...prefs,
      salaryFloor: {
        ...prefs.salaryFloor,
        period: "year",
        pj: { remote: 12_000, hybrid: 14_400, onsite: 18_000 },
      },
    });
    const at = (amount: number, contractType: string) =>
      evaluateFilters(
        job,
        {
          contractType,
          seniority: "pleno",
          workMode: "remote",
          salaryMax: { amount, currency: "XXX", period: "month" },
        },
        yearly,
        now,
      );
    expect(at(1000, "pj")).toMatchObject({ pass: true });
    expect(at(999, "pj")).toMatchObject({ pass: false });
    expect(at(500, "clt")).toMatchObject({ pass: true });
    expect(at(499, "clt")).toMatchObject({ pass: false });
  });

  it("rejects jobs older than 30 days; exactly 30 days passes; honors offsets", () => {
    expect(codes({ postedAt: "2026-05-31T00:00:00.000Z" })).toEqual([]);
    expect(codes({ postedAt: "2026-05-30T23:59:59.999Z" })).toEqual(["job_too_old"]);
    expect(codes({ postedAt: "2026-05-30T20:00:00-04:00" })).toEqual([]);
    expect(codes({ postedAt: "2026-05-30T19:59:59-04:00" })).toEqual(["job_too_old"]);
  });

  it("lists every failing rule", () => {
    const r = run(
      {
        seniority: "staff",
        workMode: "onsite",
        location: "Elsewhere",
        mainStack: "cobol",
        postedAt: "2026-01-01T00:00:00Z",
      },
      { ...job, company: "Blocked Corp" },
    );
    expect(r).toMatchObject({ status: "evaluated", pass: false });
    expect(
      codes(
        {
          seniority: "staff",
          workMode: "onsite",
          location: "Elsewhere",
          mainStack: "cobol",
          postedAt: "2026-01-01T00:00:00Z",
        },
        { ...job, company: "Blocked Corp" },
      ).sort(),
    ).toEqual(
      [
        "company_blocklisted",
        "job_too_old",
        "seniority_not_accepted",
        "stack_not_accepted",
        "work_mode_not_accepted",
      ].sort(),
    );
  });

  it("reports malformed job or facts as invalid, not as a rejection", () => {
    expect(evaluateFilters({ company: 1 }, {}, prefs, now)).toMatchObject({ status: "invalid" });
    expect(evaluateFilters(job, { workMode: "moon" }, prefs, now)).toMatchObject({
      status: "invalid",
    });
  });

  it("throws on an invalid now and rejects fractional maxAgeDays", () => {
    expect(() => evaluateFilters(job, {}, prefs, new Date(Number.NaN))).toThrow(RangeError);
    expect(preferencesSchema.safeParse({ ...prefs, maxAgeDays: 1.5 }).success).toBe(false);
  });
});

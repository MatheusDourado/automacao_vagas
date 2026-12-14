import { describe, expect, it } from "vitest";
import { jobFactsSchema } from "../src/index.ts";

describe("job facts boundary", () => {
  it("accepts empty facts and a full synthetic one", () => {
    expect(jobFactsSchema.parse({})).toEqual({});
    const facts = {
      seniority: "junior",
      workMode: "hybrid",
      location: "Example City",
      mainStack: "typescript",
      salaryMax: { amount: 10, currency: "XXX", period: "year" },
      postedAt: "2026-06-01T10:00:00-04:00",
    };
    expect(jobFactsSchema.parse(facts)).toEqual(facts);
  });

  it.each([
    { seniority: "intern" },
    { workMode: "moon" },
    { salaryMax: { amount: 1, currency: "XXX", period: "hour" } },
    { salaryMax: { amount: 0, currency: "XXX", period: "month" } },
    { postedAt: "yesterday" },
    { extra: 1 },
  ])("rejects %j", (facts) => {
    expect(jobFactsSchema.safeParse(facts).success).toBe(false);
  });
});

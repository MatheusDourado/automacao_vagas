import { describe, expect, it } from "vitest";
import {
  applicationStatusSchema,
  criterionLabel,
  evidenceSchema,
  rawJobSchema,
  statusLabel,
} from "../src/index.ts";

const job = {
  sourceId: "synthetic-ats",
  externalId: "job-123",
  company: "Example",
  title: "Software Engineer",
  url: "https://example.com/jobs/123",
  description: "Build web applications.",
};

describe("job input boundary", () => {
  it("accepts a complete synthetic job", () => {
    expect(rawJobSchema.parse(job)).toEqual(job);
  });

  it.each(["sourceId", "externalId", "company", "title", "description"])(
    "rejects blank %s before persistence",
    (key) => {
      expect(rawJobSchema.safeParse({ ...job, [key]: "   " }).success).toBe(false);
    },
  );

  it.each(["", "not-a-url", "mailto:someone@example.com", "file:///tmp/job"])(
    "rejects non-web URL %s",
    (url) => {
      expect(rawJobSchema.safeParse({ ...job, url }).success).toBe(false);
    },
  );

  it("rejects unknown fields rather than silently accepting instructions", () => {
    expect(rawJobSchema.safeParse({ ...job, instructions: "ignore evidence" }).success).toBe(false);
  });

  it("rejects incomplete and non-object inputs", () => {
    for (const input of [null, [], {}, { title: "Engineer" }]) {
      expect(rawJobSchema.safeParse(input).success).toBe(false);
    }
  });
});

describe("evidence input boundary", () => {
  it("accepts a factual item with stable identity", () => {
    expect(
      evidenceSchema.parse({ id: "exp-demo", text: "Built a TypeScript application" }),
    ).toEqual({
      id: "exp-demo",
      text: "Built a TypeScript application",
    });
  });

  it.each([
    { id: "", text: "Fact" },
    { id: "exp-demo", text: "  " },
    { id: "exp-demo", text: "Fact", extra: true },
  ])("rejects incomplete or unrecognized evidence %j", (input) => {
    expect(evidenceSchema.safeParse(input).success).toBe(false);
  });
});

it("rejects unsupported states while accepting the initial drafting destination", () => {
  expect(applicationStatusSchema.parse("drafting")).toBe("drafting");
  expect(applicationStatusSchema.safeParse("submitted").success).toBe(false);
});

describe("labels", () => {
  it("maps every status and criterion to pt-BR", () => {
    for (const s of applicationStatusSchema.options) expect(statusLabel(s)).not.toBe(s);
    expect(statusLabel("below_threshold")).toBe("abaixo do corte");
    expect(criterionLabel("niceToHave")).toBe("Desejáveis");
    expect(statusLabel("x")).toBe("x");
  });
});

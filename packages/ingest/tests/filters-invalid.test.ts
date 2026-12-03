import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applications, openDatabase } from "@careerops/db";
import { preferencesSchema } from "@careerops/scoring";
import { expect, it, vi } from "vitest";

// The filters can only report "invalid" for input the contracts already accept if the two drift apart.
vi.mock("@careerops/scoring", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@careerops/scoring")>()),
  evaluateFilters: () => ({ status: "invalid", issues: ["synthetic"] }),
}));

it("keeps the job discovered and reports issues when evaluateFilters is invalid", async () => {
  const { ingest } = await import("../src/index.ts");
  const directory = mkdtempSync(join(tmpdir(), "careerops-ingest-"));
  const db = openDatabase(join(directory, "state.sqlite"));
  try {
    const prefs = preferencesSchema.parse({
      acceptedSeniorities: ["senior"],
      workModes: {},
      acceptedStacks: ["TypeScript"],
      salaryFloor: {
        currency: "XXX",
        period: "month",
        pj: { remote: 1000, hybrid: 1000, onsite: 1000 },
      },
    });
    const job = {
      sourceId: "s",
      externalId: "1",
      company: "Example",
      title: "Engineer",
      url: "https://example.com/1",
      description: "Build things.",
    };
    const result = ingest(db, [{ job, facts: {} }], prefs, new Date("2026-12-03T12:00:00.000Z"));
    expect(result).toMatchObject({ inserted: 1, filteredOut: 0, kept: 1 });
    expect(result.details[0]).toMatchObject({ outcome: "kept_unevaluated", issues: ["synthetic"] });
    expect(db.select().from(applications).get()?.status).toBe("discovered");
  } finally {
    db.$client.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

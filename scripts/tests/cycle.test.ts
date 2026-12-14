import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createApplication,
  openDatabase,
  setAssessment,
  transition,
} from "../../packages/db/src/index.ts";
import { promoteBelowThreshold } from "../lib/cycle.ts";

const at = "2026-12-03T12:00:00.000Z";

describe("promoteBelowThreshold", () => {
  it("returns to scored only those at/above the cutoff without blocking; idempotent", () => {
    const db = openDatabase(join(mkdtempSync(join(tmpdir(), "promo-")), "s.sqlite"));
    const cases = [
      ["ok", 0.7, []],
      ["edge", 0.65, []],
      ["low", 0.6, []],
      ["blocked", 0.9, ["cargo de entrada"]],
    ] as const;
    for (const [id, score, blocking] of cases) {
      createApplication(db, {
        applicationId: id,
        jobId: `j-${id}`,
        job: {
          sourceId: "s",
          externalId: id,
          company: "C",
          title: "T",
          url: "https://x.test",
          description: "d",
        },
        at,
      });
      setAssessment(db, id, score, { score, blocking, passes: false, criteria: [] });
      transition(db, { applicationId: id, expectedVersion: 0, to: "scored", actor: "t", at });
      transition(db, {
        applicationId: id,
        expectedVersion: 1,
        to: "below_threshold",
        actor: "t",
        at,
      });
    }
    expect(promoteBelowThreshold(db, 0.65)).toBe(2);
    expect(promoteBelowThreshold(db, 0.65)).toBe(0);
    const status = (id: string) =>
      (
        db.$client.prepare("SELECT status FROM applications WHERE id = ?").get(id) as {
          status: string;
        }
      ).status;
    expect(["ok", "edge", "low", "blocked"].map(status)).toEqual([
      "scored",
      "scored",
      "below_threshold",
      "below_threshold",
    ]);
    db.$client.close();
  });
});

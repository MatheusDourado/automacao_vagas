import { describe, expect, it } from "vitest";
import { activeSourceFilter } from "../../../scripts/lib/cycle.ts";

// Uses the real config/sources.json + config/discovery.json (onlyBrazil: true).
describe("activeSourceFilter", () => {
  const active = activeSourceFilter();
  it.each([
    ["greenhouse", "QuintoAndar", true],
    ["greenhouse", "Dropbox", false],
    ["gupy", "Qualquer", true],
    ["himalayas", "Qualquer", false],
    ["email-alerts", "Qualquer", true],
  ])("%s / %s -> %s", (sourceId, company, ok) => {
    expect(active({ sourceId, company })).toBe(ok);
  });
});

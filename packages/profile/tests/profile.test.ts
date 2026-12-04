import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_MASTER_PROFILE_PATH,
  DEFAULT_PREFERENCES_PATH,
  loadMasterProfile,
  loadPreferences,
} from "../src/index.ts";

const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
const examplePath = join(repoRoot, "config", "preferences.example.json");
const example = JSON.parse(readFileSync(examplePath, "utf8"));

/** Returns the thrown message; fails the test if nothing was thrown. */
const messageOf = (fn: () => unknown): string => {
  try {
    fn();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error("expected a throw");
};

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "profile-test-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const write = (content: string) => {
  const path = join(dir, "preferences.json");
  writeFileSync(path, content);
  return path;
};

describe("loadPreferences", () => {
  it("loads the synthetic example file", () => {
    const prefs = loadPreferences(examplePath);
    expect(prefs.acceptedStacks).toEqual(["typescript"]);
    expect(prefs.salaryFloor.pj.remote).toBe(1000);
    expect(prefs.salaryFloor.cltDivisor).toBe(2);
    expect(prefs.maxAgeDays).toBe(30);
  });

  it("default path resolves to <repo root>/profile/preferences.json", () => {
    expect(existsSync(join(repoRoot, "pnpm-workspace.yaml"))).toBe(true);
    expect(DEFAULT_PREFERENCES_PATH).toBe(join(repoRoot, "profile", "preferences.json"));
  });

  it("throws on invalid JSON with the path, without echoing the file content", () => {
    const path = write('{"secretMarker": "SEGREDO-XYZ",');
    expect(() => loadPreferences(path)).toThrow();
    const message = messageOf(() => loadPreferences(path));
    expect(message).toContain(path);
    expect(message).toContain("not valid JSON");
    expect(message).not.toContain("SEGREDO-XYZ");
  });

  it("throws on schema violation, names the field, and does not echo invalid values", () => {
    const path = write(
      JSON.stringify({
        ...example,
        workModes: { ...example.workModes, hybridLocations: ["SEGREDO-XYZ", ""] },
      }),
    );
    expect(() => loadPreferences(path)).toThrow();
    const message = messageOf(() => loadPreferences(path));
    expect(message).toContain("workModes.hybridLocations.1");
    expect(message).not.toContain("SEGREDO-XYZ");
  });

  it("throws on a numeric violation and names the field", () => {
    const path = write(
      JSON.stringify({
        ...example,
        salaryFloor: { ...example.salaryFloor, pj: { ...example.salaryFloor.pj, remote: -987654 } },
      }),
    );
    expect(() => loadPreferences(path)).toThrow();
    const message = messageOf(() => loadPreferences(path));
    expect(message).toContain("salaryFloor.pj.remote");
    expect(message).not.toContain("987654");
  });

  it("throws with the path when the file is missing", () => {
    const path = join(dir, "missing.json");
    expect(() => loadPreferences(path)).toThrow();
    expect(messageOf(() => loadPreferences(path))).toContain(path);
  });
});

describe("loadMasterProfile", () => {
  const masterPath = join(repoRoot, "config", "master_profile.example.json");
  const master = JSON.parse(readFileSync(masterPath, "utf8"));
  const writeMaster = (data: unknown) => {
    const path = join(dir, "master_profile.json");
    writeFileSync(path, typeof data === "string" ? data : JSON.stringify(data));
    return path;
  };

  it("loads the synthetic example file", () => {
    expect(loadMasterProfile(masterPath).person.name).toBe("Pessoa Exemplo");
  });

  it("default path resolves to <repo root>/profile/master_profile.json", () => {
    expect(DEFAULT_MASTER_PROFILE_PATH).toBe(join(repoRoot, "profile", "master_profile.json"));
  });

  it("throws on invalid JSON without echoing content", () => {
    const path = writeMaster('{"secretMarker": "SEGREDO-XYZ",');
    const message = messageOf(() => loadMasterProfile(path));
    expect(message).toContain(path);
    expect(message).toContain("not valid JSON");
    expect(message).not.toContain("SEGREDO-XYZ");
  });

  it("names the invariant path without echoing the offending value", () => {
    const bad = structuredClone(master);
    bad.projects[0].metrics[0].value = "SEGREDO-XYZ";
    const message = messageOf(() => loadMasterProfile(writeMaster(bad)));
    expect(message).toContain("projects.0.metrics.0.value");
    expect(message).not.toContain("SEGREDO-XYZ");
  });

  it("throws with the path when the file is missing", () => {
    const path = join(dir, "missing.json");
    expect(messageOf(() => loadMasterProfile(path))).toContain(path);
  });
});

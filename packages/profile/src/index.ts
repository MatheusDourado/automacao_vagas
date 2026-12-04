import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type MasterProfile, masterProfileSchema } from "@careerops/contracts";
import { type Preferences, preferencesSchema } from "@careerops/scoring";
import type { z } from "zod";

export type { MasterProfile } from "@careerops/contracts";
export type { Preferences } from "@careerops/scoring";

// Anchored to the repo root so the path is the same whatever the cwd is.
export const DEFAULT_PREFERENCES_PATH = fileURLToPath(
  new URL("../../../profile/preferences.json", import.meta.url),
);

export const DEFAULT_MASTER_PROFILE_PATH = fileURLToPath(
  new URL("../../../profile/master_profile.json", import.meta.url),
);

/** Errors never echo file content: the file is private, and JSON/zod messages can quote it. */
function loadJson<T>(path: string, label: string, schema: z.ZodType<T>): T {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (error) {
    throw new Error(`cannot read ${label} file ${path}: ${(error as NodeJS.ErrnoException).code}`);
  }
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error(`${label} file ${path} is not valid JSON`);
  }
  const result = schema.safeParse(data);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.code}`);
    throw new Error(`invalid ${label} file ${path}: ${issues.join("; ")}`);
  }
  return result.data;
}

export const loadPreferences = (path: string): Preferences =>
  loadJson(path, "preferences", preferencesSchema);

export const loadMasterProfile = (path: string): MasterProfile =>
  loadJson(path, "master profile", masterProfileSchema);

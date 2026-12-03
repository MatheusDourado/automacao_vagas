import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type Preferences, preferencesSchema } from "@careerops/scoring";

export type { Preferences } from "@careerops/scoring";

// Anchored to the repo root so the path is the same whatever the cwd is.
export const DEFAULT_PREFERENCES_PATH = fileURLToPath(
  new URL("../../../profile/preferences.json", import.meta.url),
);

/** Errors never echo file content: the file is private, and JSON/zod messages can quote it. */
export function loadPreferences(path: string): Preferences {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (error) {
    throw new Error(
      `cannot read preferences file ${path}: ${(error as NodeJS.ErrnoException).code}`,
    );
  }
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error(`preferences file ${path} is not valid JSON`);
  }
  const result = preferencesSchema.safeParse(data);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.code}`);
    throw new Error(`invalid preferences file ${path}: ${issues.join("; ")}`);
  }
  return result.data;
}

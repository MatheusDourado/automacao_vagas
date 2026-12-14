import type { Evidence, MasterProfile, RawJob } from "@careerops/contracts";
import type { z } from "zod";
import { validateFidelity } from "./fidelity.ts";
import { emailPrompt, type Lang, tailorPrompt } from "./prompts.ts";
import { type EmailDraft, emailDraftSchema, type TailoredCv, tailoredCvSchema } from "./schemas.ts";

export { validateFidelity } from "./fidelity.ts";
export { jobLang, jobLanguage, type Lang } from "./prompts.ts";
export { type EmailDraft, emailDraftSchema, type TailoredCv, tailoredCvSchema } from "./schemas.ts";

type Request = { system: string; prompt: string };
/** Structural match for `runJson` from @careerops/llm, so tests inject a fake. */
export type Llm = <T>(schema: z.ZodType<T>, req: Request) => Promise<T>;

// One regeneration with the violations fed back; a second failure throws.
async function generate<T extends TailoredCv | EmailDraft>(
  schema: z.ZodType<T>,
  req: Request,
  llm: Llm,
  evidence: Map<string, Evidence>,
  profile: MasterProfile,
): Promise<T> {
  // The CV skills list is presentational: keep only skills the profile backs instead of failing the draft.
  const known = new Set([
    ...Object.keys(profile.skills),
    ...profile.experiences.flatMap((e) => e.stack.map((t) => t.toLowerCase())),
  ]);
  const prune = (o: T): T =>
    "skills" in o ? { ...o, skills: o.skills.filter((k) => known.has(k.trim().toLowerCase())) } : o;
  let output = prune(await llm(schema, req));
  let violations = validateFidelity(output, evidence, profile);
  if (violations.length > 0) {
    const prompt = `${req.prompt}\n\nA versão anterior violou as regras:\n- ${violations.join("\n- ")}\nCorrija usando somente as evidências.`;
    output = prune(await llm(schema, { ...req, prompt }));
    violations = validateFidelity(output, evidence, profile);
  }
  if (violations.length > 0) throw new Error(`fidelidade reprovada: ${violations.join("; ")}`);
  return output;
}

export const tailorCv = (
  job: RawJob,
  profile: MasterProfile,
  evidence: Map<string, Evidence>,
  llm: Llm,
  lang?: Lang,
) => generate(tailoredCvSchema, tailorPrompt(job, profile, evidence, lang), llm, evidence, profile);

export const writeEmail = (
  job: RawJob,
  profile: MasterProfile,
  evidence: Map<string, Evidence>,
  llm: Llm,
  lang?: Lang,
) => generate(emailDraftSchema, emailPrompt(job, profile, evidence, lang), llm, evidence, profile);

import { z } from "zod";

const text = z.string().trim().min(1);

export const tailoredCvSchema = z.strictObject({
  summary: text,
  experiences: z.array(
    z.strictObject({
      experienceId: text,
      bullets: z.array(
        z.strictObject({
          text,
          evidenceIds: z.array(text),
          metricsUsed: z.array(z.string()),
        }),
      ),
    }),
  ),
  skills: z.array(text),
  keywordsCovered: z.array(text),
  gaps: z.array(text),
});
export type TailoredCv = z.infer<typeof tailoredCvSchema>;

export const emailDraftSchema = z.strictObject({
  subject: text,
  body: text,
  evidenceIds: z.array(text),
});
export type EmailDraft = z.infer<typeof emailDraftSchema>;

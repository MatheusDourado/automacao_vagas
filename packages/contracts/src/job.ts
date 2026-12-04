import { z } from "zod";

export const rawJobSchema = z.strictObject({
  sourceId: z.string().trim().min(1),
  externalId: z.string().trim().min(1),
  company: z.string().trim().min(1),
  title: z.string().trim().min(1),
  url: z.url({ protocol: /^https?$/ }),
  description: z.string().trim().min(1),
});

export type RawJob = z.infer<typeof rawJobSchema>;

const text = z.string().trim().min(1);

// Attributes extracted from a posting; all optional because sources omit them.
export const jobFactsSchema = z.strictObject({
  seniority: z.enum(["junior", "pleno", "senior", "lead", "staff", "unknown"]).optional(),
  workMode: z.enum(["remote", "hybrid", "onsite"]).optional(),
  location: text.optional(),
  contractType: z.enum(["clt", "pj", "unknown"]).optional(),
  mainStack: text.optional(),
  salaryMax: z
    .strictObject({
      amount: z.number().positive(),
      currency: text,
      period: z.enum(["month", "year"]),
    })
    .optional(),
  postedAt: z.iso.datetime({ offset: true }).optional(),
});

export type JobFacts = z.infer<typeof jobFactsSchema>;

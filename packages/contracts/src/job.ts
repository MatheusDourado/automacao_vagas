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

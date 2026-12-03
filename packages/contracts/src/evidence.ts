import { z } from "zod";

export const evidenceSchema = z.strictObject({
  id: z.string().trim().min(1),
  text: z.string().trim().min(1),
});

export type Evidence = z.infer<typeof evidenceSchema>;

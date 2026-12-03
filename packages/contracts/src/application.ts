import { z } from "zod";

export const applicationStatusSchema = z.enum([
  "discovered",
  "filtered_out",
  "scored",
  "below_threshold",
  "drafting",
]);

export type ApplicationStatus = z.infer<typeof applicationStatusSchema>;

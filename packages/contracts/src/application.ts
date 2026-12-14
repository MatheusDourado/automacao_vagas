import { z } from "zod";

export const applicationStatusSchema = z.enum([
  "discovered",
  "filtered_out",
  "scored",
  "below_threshold",
  "drafting",
  "draft_failed",
  "pending_approval",
  "approved",
  "discarded",
  "snoozed",
  "sending",
  "sent",
  "submitted_manually",
  "action_failed",
]);

export type ApplicationStatus = z.infer<typeof applicationStatusSchema>;

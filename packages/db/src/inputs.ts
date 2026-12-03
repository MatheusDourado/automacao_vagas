import { z } from "zod";

export const idSchema = z.string().trim().min(1);
export const timestampSchema = z.iso
  .datetime()
  .refine((value) => !/\.\d{4,}Z$/.test(value), "At most millisecond precision is supported")
  .transform((value) => new Date(value).toISOString());

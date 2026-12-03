import { and, asc, eq, isNull, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { CareerDatabase } from "./database.ts";
import { idSchema, timestampSchema } from "./inputs.ts";
import { tasks } from "./schema.ts";

const enqueueSchema = z.strictObject({
  id: idSchema,
  type: z.literal("assess_fit"),
  payload: z.strictObject({ jobId: idSchema }),
  dedupeKey: idSchema,
  runAfter: timestampSchema,
});

export function enqueue(db: CareerDatabase, input: z.input<typeof enqueueSchema>) {
  const data = enqueueSchema.parse(input);
  return db.transaction(
    (tx) => {
      tx.insert(tasks).values(data).onConflictDoNothing({ target: tasks.dedupeKey }).run();
      const task = tx.select().from(tasks).where(eq(tasks.dedupeKey, data.dedupeKey)).get();
      if (!task) throw new Error("Enqueued task not found");
      return task;
    },
    { behavior: "immediate" },
  );
}

const claimSchema = z
  .strictObject({ now: timestampSchema, leaseUntil: timestampSchema })
  .refine(({ now, leaseUntil }) => leaseUntil > now, "Lease must expire after now");

export function claimTask(db: CareerDatabase, input: z.input<typeof claimSchema>) {
  const { now, leaseUntil } = claimSchema.parse(input);
  return db.transaction(
    (tx) => {
      const next = tx
        .select()
        .from(tasks)
        .where(
          and(lte(tasks.runAfter, now), or(isNull(tasks.leaseUntil), lte(tasks.leaseUntil, now))),
        )
        .orderBy(asc(tasks.runAfter), asc(tasks.id))
        .get();
      if (!next) return null;
      return (
        tx
          .update(tasks)
          .set({ leaseUntil, attempts: sql`${tasks.attempts} + 1` })
          .where(eq(tasks.id, next.id))
          .returning()
          .get() ?? null
      );
    },
    { behavior: "immediate" },
  );
}

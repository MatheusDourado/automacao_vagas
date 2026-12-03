import { jobFactsSchema, rawJobSchema } from "@careerops/contracts";
import { z } from "zod";

const text = z.string().trim().min(1);
const positive = z.number().positive();

export const preferencesSchema = z.strictObject({
  acceptedSeniorities: z.array(z.enum(["pleno", "senior", "lead", "staff"])).min(1),
  workModes: z.strictObject({
    remote: z.boolean().default(true),
    hybridLocations: z.array(text).default([]),
    onsiteLocations: z.array(text).default([]),
  }),
  acceptedStacks: z.array(text).min(1),
  blocklist: z.array(text).default([]),
  // Monthly-or-yearly floors for PJ + pleno; seniority and CLT derive from it.
  salaryFloor: z.strictObject({
    currency: text,
    period: z.enum(["month", "year"]),
    pj: z.strictObject({ remote: positive, hybrid: positive, onsite: positive }),
    seniorMultiplier: z.number().min(1).default(1),
    cltDivisor: z.number().min(1).default(1),
  }),
  maxAgeDays: z.number().int().positive().default(30),
});
export type Preferences = z.infer<typeof preferencesSchema>;

export type FilterCode =
  | "seniority_not_accepted"
  | "work_mode_not_accepted"
  | "stack_not_accepted"
  | "company_blocklisted"
  | "salary_below_floor"
  | "job_too_old";

/** "invalid" means the input is unusable and must not be treated as a filter rejection. */
export type FilterResult =
  | { status: "invalid"; issues: string[] }
  | { status: "evaluated"; pass: boolean; reasons: Array<{ code: FilterCode; detail: string }> };

const DAY_MS = 86_400_000;

export const normalize = (s: string): string =>
  s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

// Annual amounts are divided by 12: deliberately lenient (never eliminates without proof).
// Hourly pay is not representable in the contract.
const monthly = (m: { amount: number; period: "month" | "year" }) =>
  m.period === "year" ? m.amount / 12 : m.amount;

/**
 * Missing-data policy: an absent fact (or seniority "unknown") never eliminates a job.
 * Likewise kept: hybrid/onsite without a known location and salary in another currency
 * than the floor (no conversion here), because no violation can be proven.
 * Salary floor with unknown dimensions uses the lowest plausible one: any work mode ->
 * min of the three; unknown contract -> CLT; unknown seniority -> pleno.
 * Bad job data returns status "invalid" instead of throwing; an invalid `now` throws.
 */
export function evaluateFilters(
  jobInput: unknown,
  factsInput: unknown,
  preferences: Preferences,
  now: Date,
): FilterResult {
  if (Number.isNaN(now.getTime())) throw new RangeError("now must be a valid Date");
  const job = rawJobSchema.safeParse(jobInput);
  const facts = jobFactsSchema.safeParse(factsInput ?? {});
  const issues = [
    ...(job.success ? [] : job.error.issues.map((i) => `job.${i.path.join(".")}: ${i.message}`)),
    ...(facts.success
      ? []
      : facts.error.issues.map((i) => `facts.${i.path.join(".")}: ${i.message}`)),
  ];
  if (!job.success || !facts.success) return { status: "invalid", issues };

  const f = facts.data;
  const reasons: Array<{ code: FilterCode; detail: string }> = [];
  const fail = (code: FilterCode, detail: string) => reasons.push({ code, detail });
  const set = (xs: string[]) => new Set(xs.map(normalize));

  if (
    f.seniority &&
    f.seniority !== "unknown" &&
    // junior só vem de label explícito e nunca é aceito (acceptedSeniorities não o lista)
    (f.seniority === "junior" || !preferences.acceptedSeniorities.includes(f.seniority))
  ) {
    fail("seniority_not_accepted", f.seniority);
  }
  if (f.workMode === "remote" && !preferences.workModes.remote) {
    fail("work_mode_not_accepted", f.workMode);
  } else if ((f.workMode === "hybrid" || f.workMode === "onsite") && f.location) {
    // ATS locations look like "City, ST, Country": match by containment.
    const loc = normalize(f.location);
    const accepted =
      preferences.workModes[f.workMode === "hybrid" ? "hybridLocations" : "onsiteLocations"];
    if (!accepted.some((l) => loc.includes(normalize(l)))) {
      fail("work_mode_not_accepted", `${f.workMode} in ${f.location}`);
    }
  }
  if (f.mainStack && !set(preferences.acceptedStacks).has(normalize(f.mainStack))) {
    fail("stack_not_accepted", f.mainStack);
  }
  if (set(preferences.blocklist).has(normalize(job.data.company))) {
    fail("company_blocklisted", job.data.company);
  }
  const floor = preferences.salaryFloor;
  const base = f.workMode ? floor.pj[f.workMode] : Math.min(...Object.values(floor.pj));
  const needed =
    (monthly({ amount: base, period: floor.period }) *
      (f.seniority && f.seniority !== "unknown" && f.seniority !== "pleno"
        ? floor.seniorMultiplier
        : 1)) /
    (f.contractType === "pj" ? 1 : floor.cltDivisor);
  if (
    f.salaryMax &&
    normalize(f.salaryMax.currency) === normalize(floor.currency) &&
    monthly(f.salaryMax) < needed
  ) {
    fail("salary_below_floor", `${monthly(f.salaryMax)} < ${needed} ${floor.currency}/month`);
  }
  if (f.postedAt && now.getTime() - Date.parse(f.postedAt) > preferences.maxAgeDays * DAY_MS) {
    fail("job_too_old", f.postedAt);
  }
  return { status: "evaluated", pass: reasons.length === 0, reasons };
}

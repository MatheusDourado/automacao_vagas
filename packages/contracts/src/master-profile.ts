import { z } from "zod";
import type { Evidence } from "./evidence.ts";

// RFC 6.5 also lists `preferences` here; they live in profile/preferences.json (loadPreferences).
const id = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "id must be lowercase kebab-case");
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "expected YYYY-MM");
const text = z.string().trim().min(1);
const metric = z.strictObject({ value: text, what: text });
const stack = z.array(text);

const achievement = z.strictObject({
  id,
  text,
  metrics: z.array(metric),
  proof: z.string().optional(),
});

export const masterProfileSchema = z
  .strictObject({
    person: z.strictObject({
      name: z.string(),
      email: z.string(),
      phone: z.string(),
      location: z.string(),
      links: z.strictObject({ github: z.string(), linkedin: z.string(), portfolio: z.string() }),
    }),
    experiences: z.array(
      z.strictObject({
        id,
        company: text,
        title: text,
        titleEn: text.optional(),
        companyEn: text.optional(),
        start: month,
        end: month.nullable(),
        stack,
        achievements: z.array(achievement),
      }),
    ),
    projects: z.array(
      z.strictObject({
        id,
        name: text,
        text,
        stack,
        metrics: z.array(metric),
        proof: z.string().optional(),
      }),
    ),
    education: z.array(
      z.strictObject({
        id,
        institution: text,
        degree: text,
        degreeEn: text.optional(),
        institutionEn: text.optional(),
        start: month,
        end: month.nullable(),
      }),
    ),
    skills: z.record(
      z.string(),
      z.strictObject({
        years: z.number().min(0),
        level: z.enum(["novice", "intermediate", "advanced", "expert"]),
      }),
    ),
  })
  .superRefine((p, ctx) => {
    const seen = new Set<string>();
    const checkId = (value: string, path: (string | number)[]) => {
      if (seen.has(value)) ctx.addIssue({ code: "custom", path, message: "duplicate id" });
      seen.add(value);
    };
    const checkRange = (start: string, end: string | null, path: (string | number)[]) => {
      if (end !== null && end < start) {
        ctx.addIssue({ code: "custom", path: [...path, "end"], message: "end before start" });
      }
    };
    // Anti-invention anchor: a metric must be quoted from the text it supports.
    const checkMetrics = (
      body: string,
      metrics: { value: string }[],
      path: (string | number)[],
    ) => {
      metrics.forEach((m, k) => {
        if (!body.includes(m.value)) {
          ctx.addIssue({
            code: "custom",
            path: [...path, "metrics", k, "value"],
            message: "metric value must appear literally in the text",
          });
        }
      });
    };
    p.experiences.forEach((e, i) => {
      checkId(e.id, ["experiences", i, "id"]);
      checkRange(e.start, e.end, ["experiences", i]);
      e.achievements.forEach((a, j) => {
        const path = ["experiences", i, "achievements", j];
        checkId(a.id, [...path, "id"]);
        checkMetrics(a.text, a.metrics, path);
      });
    });
    p.projects.forEach((pr, i) => {
      checkId(pr.id, ["projects", i, "id"]);
      checkMetrics(pr.text, pr.metrics, ["projects", i]);
    });
    p.education.forEach((ed, i) => {
      checkId(ed.id, ["education", i, "id"]);
      checkRange(ed.start, ed.end, ["education", i]);
    });
    for (const key of Object.keys(p.skills)) {
      if (key !== key.toLowerCase()) {
        ctx.addIssue({
          code: "custom",
          path: ["skills", key],
          message: "skill key must be lowercase",
        });
      }
    }
  });

export type MasterProfile = z.infer<typeof masterProfileSchema>;

/** Every citable item of the profile, keyed by id. */
export function evidenceIndex(profile: MasterProfile): Map<string, Evidence> {
  const index = new Map<string, Evidence>();
  const add = (id: string, text: string) => index.set(id, { id, text });
  for (const e of profile.experiences) {
    add(e.id, `${e.title} @ ${e.company} (${e.start}–${e.end ?? "atual"})`);
    for (const a of e.achievements) add(a.id, a.text);
  }
  for (const p of profile.projects) add(p.id, p.text);
  for (const ed of profile.education) {
    add(ed.id, `${ed.degree} @ ${ed.institution} (${ed.start}–${ed.end ?? "atual"})`);
  }
  return index;
}

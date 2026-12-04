import type { Evidence, MasterProfile } from "@careerops/contracts";
import type { EmailDraft, TailoredCv } from "./schemas.ts";

// digits with optional decimal part and a magnitude/percent suffix ("40%", "150 mil", "2k")
const NUMBER = /\d+(?:[.,]\d+)*(?:\s?mil\b|%|k\b)?/gi;
const norm = (s: string) => s.replace(/\s+/g, " ").toLowerCase();

function checkText(
  where: string,
  text: string,
  ids: string[],
  evidence: Map<string, Evidence>,
  out: string[],
) {
  if (ids.length === 0) out.push(`${where}: sem evidenceIds`);
  const known = ids.filter((id) => {
    if (evidence.has(id)) return true;
    out.push(`${where}: evidenceId inexistente "${id}"`);
    return false;
  });
  const haystack = known.map((id) => norm(evidence.get(id)?.text ?? ""));
  for (const n of text.match(NUMBER) ?? []) {
    // whole-number match: "5" must not pass because the evidence says "2015"
    const whole = new RegExp(
      `(?<![\\d.,])${norm(n).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\d])`,
    );
    if (!haystack.some((h) => whole.test(h))) {
      out.push(`${where}: número "${n}" não aparece literalmente nas evidências citadas`);
    }
  }
}

/** Violations of RFC 6.4 / ADR 0005; empty list means the output is grounded. */
export function validateFidelity(
  output: TailoredCv | EmailDraft,
  evidence: Map<string, Evidence>,
  profile: MasterProfile,
): string[] {
  const out: string[] = [];
  if ("body" in output) {
    const words = output.body.trim().split(/\s+/).length;
    if (words > 150) out.push(`e-mail com ${words} palavras (máximo 150)`);
    checkText("e-mail", `${output.subject}\n${output.body}`, output.evidenceIds, evidence, out);
    return out;
  }
  const experienceIds = new Set(profile.experiences.map((e) => e.id));
  const cited = new Set<string>();
  for (const exp of output.experiences) {
    if (!experienceIds.has(exp.experienceId)) {
      out.push(`experienceId inexistente "${exp.experienceId}"`);
    }
    exp.bullets.forEach((b, i) => {
      for (const id of b.evidenceIds) cited.add(id);
      checkText(`${exp.experienceId}[${i}]`, b.text, b.evidenceIds, evidence, out);
    });
  }
  // the summary cites nothing: its numbers must come from something the bullets cite
  const sumNumbers = output.summary.match(NUMBER) ?? [];
  const pool = [...cited].map((id) => norm(evidence.get(id)?.text ?? ""));
  for (const n of sumNumbers) {
    if (!pool.some((h) => h.includes(norm(n)))) out.push(`resumo: número "${n}" sem evidência`);
  }
  // skills listed on the CV must exist in the profile (blocks injected stacks like "Rust")
  const known = new Set([
    ...Object.keys(profile.skills),
    ...profile.experiences.flatMap((e) => e.stack.map((t) => t.toLowerCase())),
  ]);
  for (const skill of output.skills) {
    if (!known.has(skill.trim().toLowerCase())) out.push(`skill fora do perfil "${skill}"`);
  }
  for (const id of evidence.keys()) {
    if (output.summary.includes(id))
      out.push(`resumo: contém o id "${id}" (IDs não entram no texto)`);
  }
  return out;
}

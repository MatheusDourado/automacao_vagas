// Gera CV + e-mail para uma vaga. Uso: node scripts/draft_one.ts --job-json <caminho> [--profile <caminho>] [--application <id>]
// Leitura do banco (--db/--application) depende das colunas de score, ainda inexistentes: por ora só --job-json.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { evidenceIndex, rawJobSchema } from "../packages/contracts/src/index.ts";
import { checkPdf, renderCv } from "../packages/cv/src/index.ts";
import { runJson } from "../packages/llm/src/index.ts";
import { DEFAULT_MASTER_PROFILE_PATH, loadMasterProfile } from "../packages/profile/src/index.ts";
import { tailorCv, validateFidelity, writeEmail } from "../packages/writer/src/index.ts";

const flag = (name: string) => {
  const v = process.argv[process.argv.indexOf(name) + 1];
  return process.argv.includes(name) && v && !v.startsWith("--") ? v : undefined;
};
const jobPath = flag("--job-json");
if (!jobPath) throw new Error("--job-json <caminho> é obrigatório");
const job = rawJobSchema.parse(JSON.parse(readFileSync(jobPath, "utf8")));
const profile = loadMasterProfile(flag("--profile") ?? DEFAULT_MASTER_PROFILE_PATH);
const evidence = evidenceIndex(profile);
const id = flag("--application") ?? `${job.sourceId}-${job.externalId}`.replace(/[^\w-]/g, "_");
const outDir = fileURLToPath(new URL(`../.local/artifacts/${id}/`, import.meta.url));
mkdirSync(outDir, { recursive: true });

const llm = (schema: Parameters<typeof runJson>[0], req: Parameters<typeof runJson>[1]) =>
  runJson(schema, req);
const tailored = await tailorCv(job, profile, evidence, llm as never);
const email = await writeEmail(job, profile, evidence, llm as never);
const rendered = renderCv(profile, tailored, outDir);
checkPdf(rendered.pdfPath, tailored);
const emailPath = `${outDir}email.json`;
writeFileSync(emailPath, JSON.stringify(email, null, 2));

console.log("fidelidade cv:", validateFidelity(tailored, evidence, profile).length, "violações");
console.log("fidelidade email:", validateFidelity(email, evidence, profile).length, "violações");
console.log("assunto:", email.subject, "\n", email.body);
for (const [name, path] of [
  ["pdf", rendered.pdfPath],
  ["cv.json", rendered.jsonPath],
  ["email", emailPath],
] as const) {
  console.log(name, path, createHash("sha256").update(readFileSync(path)).digest("hex"));
}

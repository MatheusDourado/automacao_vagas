// Captura única de vagas públicas para evals/fixtures. Usa rede; NÃO roda em CI.
// Listar candidatas:   node evals/capture.ts
// Congelar escolhidas: node evals/capture.ts greenhouse/vtex/123 lever/toptal/<uuid> ashby/posthog/<uuid>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { setTimeout } from "node:timers/promises";

type Item = Record<string, unknown>;
const URLS: Record<string, (b: string) => string> = {
  greenhouse: (b) => `https://boards-api.greenhouse.io/v1/boards/${b}/jobs?content=true`,
  lever: (b) => `https://api.lever.co/v0/postings/${b}?mode=json`,
  ashby: (b) => `https://api.ashbyhq.com/posting-api/job-board/${b}?includeCompensation=true`,
};
const MAX_TEXT = 15_000; // teto defensivo por campo de texto
// Só os campos que os conectores leem (packages/discovery/src/*.ts).
const KEEP: Record<string, string[]> = {
  greenhouse: [
    "id",
    "title",
    "absolute_url",
    "content",
    "location",
    "first_published",
    "company_name",
  ],
  lever: [
    "id",
    "text",
    "hostedUrl",
    "descriptionPlain",
    "description",
    "lists",
    "additionalPlain",
    "additional",
    "categories",
    "workplaceType",
    "salaryRange",
    "createdAt",
  ],
  ashby: [
    "id",
    "title",
    "jobUrl",
    "descriptionPlain",
    "location",
    "secondaryLocations",
    "workplaceType",
    "compensation",
    "publishedAt",
  ],
};
const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
// Telefones: internacional (+55 11 91234-5678, +1 (415) 555-0100) e BR nacional ((11) 91234-5678) e EUA (415-555-0100, (415) 555-0100).
const PHONE =
  /\+\d{1,3}[\s.-]?\(?\d{1,4}\)?(?:[\s.-]?\d{2,4}){2,4}|\(\d{2}\)\s?\d{4,5}-\d{4}|(?<![\w,.$-])(?:\(\d{3}\)\s?|\d{3}[\s.-])\d{3}[\s.-]\d{4}(?![\w,-])/g;

const sources = JSON.parse(
  readFileSync(new URL("../config/sources.json", import.meta.url), "utf8"),
) as Array<{ connector: string; board: string; company: string }>;
const picks = process.argv.slice(2);
const wanted = new Set(picks.map((p) => p.split("/").slice(0, 2).join("/")));

const scrub = (v: unknown): unknown => {
  if (typeof v === "string")
    return v
      .replace(EMAIL, "[email removido]")
      .replace(PHONE, "[telefone removido]")
      .slice(0, MAX_TEXT);
  if (Array.isArray(v)) return v.map(scrub);
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrub(x)]));
  }
  return v;
};

for (const s of sources) {
  const key = `${s.connector}/${s.board}`;
  if (picks.length > 0 && !wanted.has(key)) continue;
  const body = (await (await fetch(URLS[s.connector]?.(s.board) ?? "")).json()) as unknown;
  const items = (Array.isArray(body) ? body : (body as Item).jobs) as Item[];
  for (const it of items) {
    const id = String(it.id);
    if (picks.length === 0) {
      const loc = JSON.stringify(
        it.location ?? (it.categories as Item | undefined)?.location ?? "",
      );
      const sal = it.compensation || it.salaryRange ? "SAL" : "";
      console.log(
        `${key}/${id}\t${String(it.title ?? it.text).slice(0, 60)}\t${loc.slice(0, 40)}\t${it.workplaceType ?? ""}\t${sal}`,
      );
    } else if (picks.includes(`${key}/${id}`)) {
      mkdirSync(new URL("fixtures/", import.meta.url), { recursive: true });
      const file = new URL(
        `fixtures/${s.connector}-${s.board}-${id.slice(0, 8)}.json`,
        import.meta.url,
      );
      const fixture = {
        connector: s.connector,
        board: s.board,
        company: s.company,
        item: scrub(
          Object.fromEntries(Object.entries(it).filter(([k]) => KEEP[s.connector]?.includes(k))),
        ),
      };
      writeFileSync(file, `${JSON.stringify(fixture, null, 2)}\n`);
      console.log(`capturado ${key}/${id}`);
    }
  }
  await setTimeout(1000);
}

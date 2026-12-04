import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { MasterProfile } from "@careerops/contracts";
import type { TailoredCv } from "@careerops/writer";

const TEMPLATE = fileURLToPath(new URL("../templates/cv.typ", import.meta.url));
const BIN = { typst: "/opt/homebrew/bin/typst", pdftotext: "/opt/homebrew/bin/pdftotext" };
const mmaaaa = (m: string | null) => (m ? `${m.slice(5)}/${m.slice(0, 4)}` : "atual");

export type RenderResult = { pdfPath: string; jsonPath: string; sha256: string };

export function renderCv(
  profile: MasterProfile,
  tailored: TailoredCv,
  outDir: string,
): RenderResult {
  mkdirSync(outDir, { recursive: true });
  const { person } = profile;
  const data = {
    person,
    contacts: [person.email, person.phone, person.location, ...Object.values(person.links)].filter(
      Boolean,
    ),
    summary: tailored.summary,
    experiences: tailored.experiences.flatMap((te) => {
      const e = profile.experiences.find((x) => x.id === te.experienceId);
      if (!e) throw new Error(`experienceId desconhecido: ${te.experienceId}`);
      return [
        {
          title: e.title,
          company: e.company,
          start: mmaaaa(e.start),
          end: mmaaaa(e.end),
          bullets: te.bullets.map((b) => b.text),
        },
      ];
    }),
    skills: tailored.skills,
    education: profile.education.map((e) => ({
      degree: e.degree,
      institution: e.institution,
      start: mmaaaa(e.start),
      end: mmaaaa(e.end),
    })),
  };
  const jsonPath = join(outDir, "cv.json");
  const pdfPath = join(outDir, "cv.pdf");
  writeFileSync(jsonPath, JSON.stringify(data, null, 2));
  // --root / lets Typst read the absolute data path
  execFileSync(
    BIN.typst,
    ["compile", "--root", "/", "--input", `data=${jsonPath}`, TEMPLATE, pdfPath],
    { stdio: "pipe" },
  );
  return {
    pdfPath,
    jsonPath,
    sha256: createHash("sha256").update(readFileSync(pdfPath)).digest("hex"),
  };
}

// Whitespace is dropped: line wraps after "/" or "-" turn into spaces in pdftotext output.
const flat = (s: string) => s.normalize("NFKC").replace(/\s+/g, "");

/** Throws unless every bullet appears in order in the PDF text and it has at most 2 pages. */
export function checkPdf(pdfPath: string, tailored: TailoredCv): void {
  const text = execFileSync(BIN.pdftotext, ["-layout", pdfPath, "-"], { encoding: "utf8" });
  const pages = text.split("\f").length - 1; // pdftotext ends every page with a form feed
  if (pages > 2) throw new Error(`PDF com ${pages} páginas (máximo 2)`);
  const body = flat(text);
  let cursor = 0;
  for (const b of tailored.experiences.flatMap((e) => e.bullets)) {
    const at = body.indexOf(flat(b.text), cursor);
    if (at < 0) throw new Error(`bullet ausente ou fora de ordem no PDF: ${b.text.slice(0, 60)}`);
    cursor = at + 1;
  }
}

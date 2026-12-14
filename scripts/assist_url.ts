// Roda o assistente numa URL (teste manual, sem Telegram). Uso: node scripts/assist_url.ts <url> [--headed] [--generic]
// Para antes do envio final; imprime o resultado em JSON.

import { assist } from "../packages/apply/src/index.ts";
import { DEFAULT_MASTER_PROFILE_PATH, loadMasterProfile } from "../packages/profile/src/index.ts";
import { browserProfileDir, dataRoot } from "./lib/env.ts";

const url = process.argv.find((a) => a.startsWith("http"));
if (!url) throw new Error("informe a URL da vaga");
const generic = process.argv.includes("--generic");
// --generic never fills anything, so it needs no (private) profile.
const person = generic
  ? { name: "", email: "", phone: "", links: { linkedin: "" } }
  : loadMasterProfile(DEFAULT_MASTER_PROFILE_PATH).person;
const out = await assist({
  url,
  candidate: {
    name: person.name,
    email: person.email,
    phone: person.phone,
    linkedin: person.links.linkedin,
  },
  cvPath: process.env.ORCA_ASSIST_CV ?? "",
  profileDir: browserProfileDir(),
  outDir: `${dataRoot()}/artifacts/assistant`,
  label: `manual-${Date.now()}`,
  headed: process.argv.includes("--headed"),
  ...(generic && { adapter: "generic" as const }),
});
console.log(JSON.stringify(out, null, 1));

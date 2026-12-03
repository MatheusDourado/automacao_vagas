// Smoke ao vivo: chama cada conector uma vez com fetch real. Não persiste nada; não roda em CI/testes.
// Uso: node scripts/smoke_sources.ts
import { readFileSync } from "node:fs";
import { setTimeout } from "node:timers/promises";
import { fetchAshby, fetchGreenhouse, fetchLever } from "../packages/discovery/src/index.ts";

const FETCHERS = { greenhouse: fetchGreenhouse, lever: fetchLever, ashby: fetchAshby } as const;
type Connector = keyof typeof FETCHERS;
interface Source {
  connector: Connector;
  board: string;
  company: string;
  why: string;
  termsCheckedAt: string;
}

function validate(data: unknown): Source[] {
  if (!Array.isArray(data)) throw new Error("sources.json deve ser um array");
  const seen = new Set<string>();
  return data.map((s, i) => {
    const o = (s ?? {}) as Record<string, unknown>;
    for (const k of ["board", "company", "why", "termsCheckedAt"]) {
      if (typeof o[k] !== "string" || o[k] === "") throw new Error(`#${i}: campo ${k} inválido`);
    }
    if (typeof o.connector !== "string" || !(o.connector in FETCHERS)) {
      throw new Error(`#${i}: connector inválido: ${String(o.connector)}`);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(o.termsCheckedAt as string)) {
      throw new Error(`#${i}: termsCheckedAt deve ser AAAA-MM-DD`);
    }
    if (!/^[A-Za-z0-9_-]+$/.test(o.board as string)) throw new Error(`#${i}: board inválido`);
    const key = `${o.connector}/${o.board}`.toLowerCase();
    if (seen.has(key)) throw new Error(`#${i}: fonte duplicada ${key}`);
    seen.add(key);
    return o as unknown as Source;
  });
}

const raw = readFileSync(new URL("../config/sources.json", import.meta.url), "utf8");
for (const s of validate(JSON.parse(raw))) {
  const label = `${s.connector}/${s.board}`.padEnd(28);
  try {
    const r = await FETCHERS[s.connector](s.board);
    const first = r.rejected[0]?.reason.slice(0, 120) ?? "-";
    console.log(
      `${label} ok    accepted=${r.accepted.length} rejected=${r.rejected.length} first_rejection=${first}`,
    );
    if (r.rejected.length > 0) process.exitCode = 1;
  } catch (e) {
    console.log(`${label} ERROR ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  }
  await setTimeout(1000); // pausa entre chamadas para não sobrecarregar os provedores
}

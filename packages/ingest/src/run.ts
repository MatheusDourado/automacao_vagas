import type { CareerDatabase } from "@careerops/db";
import type { Preferences } from "@careerops/scoring";
import { type IngestItem, ingest } from "./ingest.ts";

export interface Source {
  connector: string;
  board: string;
  company: string;
  why: string;
  termsCheckedAt: string;
  /** País-sede da empresa (ISO 3166-1 alfa-2) ou "mixed" para agregadores. */
  companyCountry: string;
  enabled: boolean;
  /** Só email-alerts: padrões de remetente que o Mail.app pode ler. */
  senders?: string[];
}

export type Fetcher = (
  board: string,
  options: { company: string; senders?: string[] },
) => Promise<{ accepted: IngestItem[]; rejected: unknown[] }>;

/** Valida config/sources.json; `connectors` são os nomes de conectores conhecidos. */
export function validateSources(data: unknown, connectors: readonly string[]): Source[] {
  if (!Array.isArray(data)) throw new Error("sources.json deve ser um array");
  const seen = new Set<string>();
  return data.map((s, i) => {
    const o = (s ?? {}) as Record<string, unknown>;
    for (const k of ["board", "company", "why", "termsCheckedAt"]) {
      if (typeof o[k] !== "string" || o[k] === "") throw new Error(`#${i}: campo ${k} inválido`);
    }
    if (typeof o.companyCountry !== "string" || !/^([A-Z]{2}|mixed)$/.test(o.companyCountry)) {
      throw new Error(`#${i}: companyCountry deve ser ISO de 2 letras maiúsculas ou "mixed"`);
    }
    if (typeof o.enabled !== "boolean") throw new Error(`#${i}: enabled deve ser booleano`);
    if (o.connector === "email-alerts") {
      const ok = Array.isArray(o.senders) && o.senders.length > 0;
      if (!ok || !(o.senders as unknown[]).every((x) => typeof x === "string" && x !== "")) {
        throw new Error(`#${i}: senders deve ser lista não vazia de textos`);
      }
    }
    if (typeof o.connector !== "string" || !connectors.includes(o.connector)) {
      throw new Error(`#${i}: connector inválido: ${String(o.connector)}`);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(o.termsCheckedAt as string)) {
      throw new Error(`#${i}: termsCheckedAt deve ser AAAA-MM-DD`);
    }
    // "dono/repo" só para github-issues, termo de busca (com espaços) para gupy; demais usam token simples
    const boardPattern =
      o.connector === "github-issues"
        ? /^[\w.-]+\/[\w.-]+$/
        : o.connector === "gupy"
          ? /^[A-Za-z0-9 -]+$/
          : /^[A-Za-z0-9_-]+$/;
    if (!boardPattern.test(o.board as string)) throw new Error(`#${i}: board inválido`);
    const key = `${o.connector}/${o.board}`.toLowerCase();
    if (seen.has(key)) throw new Error(`#${i}: fonte duplicada ${key}`);
    seen.add(key);
    return o as unknown as Source;
  });
}

/** Fontes habilitadas; com onlyBrazil, só empresas brasileiras ("mixed" fora), salvo email-alerts (filtrado por vaga). */
export function selectSources(
  sources: readonly Source[],
  config: { onlyBrazil: boolean },
): Source[] {
  return sources.filter(
    (s) =>
      s.enabled &&
      (!config.onlyBrazil || s.companyCountry === "BR" || s.connector === "email-alerts"),
  );
}

export interface SourceRun {
  source: string;
  fetched: number;
  rejected: number;
  /** Itens aceitos pelo conector mas sem nenhum fato (o mapeamento não extraiu nada). */
  withoutFacts: number;
  inserted: number;
  duplicates: number;
  invalid: number;
  filteredOut: number;
  kept: number;
  error?: string;
}

export type RunTotals = Omit<SourceRun, "source" | "error"> & { errors: number };

/** Busca cada fonte e ingere; falha em uma fonte é registrada e não aborta as demais. */
export async function runOnce(args: {
  sources: readonly Source[];
  fetchers: Readonly<Record<string, Fetcher>>;
  db: CareerDatabase;
  preferences: Preferences;
  now: Date;
}): Promise<{ sources: SourceRun[]; totals: RunTotals }> {
  const totals: RunTotals = {
    fetched: 0,
    rejected: 0,
    withoutFacts: 0,
    inserted: 0,
    duplicates: 0,
    invalid: 0,
    filteredOut: 0,
    kept: 0,
    errors: 0,
  };
  const sources: SourceRun[] = [];
  for (const s of args.sources) {
    const run: SourceRun = {
      source: `${s.connector}/${s.board}`,
      fetched: 0,
      rejected: 0,
      withoutFacts: 0,
      inserted: 0,
      duplicates: 0,
      invalid: 0,
      filteredOut: 0,
      kept: 0,
    };
    try {
      const fetcher = args.fetchers[s.connector];
      if (!fetcher) throw new Error(`sem fetcher para ${s.connector}`);
      const r = await fetcher(s.board, {
        company: s.company,
        ...(s.senders ? { senders: s.senders } : {}),
      });
      const i = ingest(args.db, r.accepted, args.preferences, args.now);
      run.fetched = r.accepted.length;
      run.rejected = r.rejected.length;
      run.withoutFacts = r.accepted.filter((x) => Object.keys(x.facts).length === 0).length;
      run.inserted = i.inserted;
      run.duplicates = i.duplicates;
      run.invalid = i.invalid;
      run.filteredOut = i.filteredOut;
      run.kept = i.kept;
    } catch (e) {
      run.error = e instanceof Error ? e.message : String(e);
      totals.errors++;
    }
    for (const k of Object.keys(totals) as (keyof RunTotals)[]) {
      if (k !== "errors") totals[k] += run[k];
    }
    sources.push(run);
  }
  return { sources, totals };
}

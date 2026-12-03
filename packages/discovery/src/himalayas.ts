import {
  assertAllBoard,
  type ConnectorOptions,
  collect,
  compact,
  type DiscoveryResult,
  getJson,
  isRecord,
  joinLocations,
  num,
  str,
  toIso,
} from "./common.ts";
import { inferFacts } from "./heuristics.ts";

export const HIMALAYAS_SOURCE = "himalayas";

const MAX_PAGES = 3;
const PAGE_SIZE = 20; // máximo documentado por requisição
const SENIORITY = { "mid-level": "pleno", senior: "senior" } as const;
const PERIODS = { annual: "year", monthly: "month" } as const; // hourly/weekly: sem fato

const lookup = <T extends object>(table: T, key: unknown): T[keyof T] | undefined =>
  typeof key === "string" ? table[key.toLowerCase() as keyof T] : undefined;

function salaryMax(item: Record<string, unknown>) {
  const amount = num(item.maxSalary);
  const currency = str(item.currency);
  const period = lookup(PERIODS, item.salaryPeriod);
  return amount !== undefined && amount > 0 && currency && period
    ? { amount, currency, period }
    : undefined;
}

/** Paginação por cursor, no máximo 3 páginas; todas as vagas são remotas (board só de remoto). */
export async function fetchHimalayas(
  board: string,
  options: ConnectorOptions = {},
): Promise<DiscoveryResult> {
  assertAllBoard(board);
  const items: unknown[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const query = `limit=${PAGE_SIZE}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const body = await getJson(`https://himalayas.app/jobs/api?${query}`, options);
    if (!isRecord(body) || !Array.isArray(body.jobs)) {
      throw new Error("resposta da API não contém a lista esperada");
    }
    items.push(...body.jobs);
    cursor = str(body.nextCursor);
    if (!cursor) break;
  }
  return collect(items, (item) => {
    const name = str(item.companyName) ?? str(options.company);
    const description = str(item.description) ?? str(item.excerpt);
    const location = joinLocations(undefined, item.locationRestrictions);
    const inferred = inferFacts({ title: str(item.title), company: name, description });
    const levels = Array.isArray(item.seniority) ? item.seniority : [];
    // só um nível estruturado mapeável decide; Entry-level/Executive não têm equivalente no enum
    const structured = levels.length === 1 ? lookup(SENIORITY, levels[0]) : undefined;
    return {
      candidate: {
        sourceId: HIMALAYAS_SOURCE,
        externalId: item.guid,
        company: name,
        title: item.title,
        url: item.applicationLink, // os termos exigem o link de candidatura fornecido
        description,
      },
      facts: compact({
        seniority: structured ?? inferred.seniority,
        location,
        workMode: "remote",
        salaryMax: salaryMax(item),
        postedAt: typeof item.pubDate === "number" ? toIso(item.pubDate * 1000) : undefined,
      }),
    };
  });
}

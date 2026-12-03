import {
  assertId,
  type ConnectorOptions,
  collect,
  compact,
  type DiscoveryResult,
  getJson,
  isRecord,
  joinLocations,
  num,
  parseWorkMode,
  str,
  toIso,
} from "./common.ts";
import { inferFacts } from "./heuristics.ts";

export const ASHBY_SOURCE = "ashby";

const INTERVALS: Record<string, "month" | "year"> = { "1 YEAR": "year", "1 MONTH": "month" };

/** Só mapeia quando há exatamente um componente Salary com teto, moeda e intervalo conhecidos. */
function salaryMax(compensation: unknown) {
  if (!isRecord(compensation)) return undefined;
  const tiers = Array.isArray(compensation.compensationTiers)
    ? compensation.compensationTiers
        .filter(isRecord)
        .flatMap((t) => (Array.isArray(t.components) ? t.components : []))
    : [];
  const components = (
    Array.isArray(compensation.summaryComponents) && compensation.summaryComponents.length > 0
      ? compensation.summaryComponents
      : tiers
  ).filter(isRecord);
  const salaries = components.filter(
    (c) => c.compensationType === "Salary" && (num(c.maxValue) ?? 0) > 0,
  );
  const only = salaries.length === 1 ? salaries[0] : undefined;
  const amount = num(only?.maxValue);
  const currency = str(only?.currencyCode);
  const period = typeof only?.interval === "string" ? INTERVALS[only.interval] : undefined;
  return amount !== undefined && currency && period ? { amount, currency, period } : undefined;
}

export async function fetchAshby(
  board: string,
  options: ConnectorOptions = {},
): Promise<DiscoveryResult> {
  const url = `https://api.ashbyhq.com/posting-api/job-board/${assertId(board)}?includeCompensation=true`;
  const body = await getJson(url, options);
  return collect(isRecord(body) ? body.jobs : undefined, (item) => {
    const jobUrl = str(item.jobUrl);
    const name = str(options.company) ?? board;
    const description = str(item.descriptionPlain) ?? str(item.descriptionHtml);
    const location = joinLocations(
      item.location,
      Array.isArray(item.secondaryLocations)
        ? item.secondaryLocations.map((l) => (isRecord(l) ? l.location : undefined))
        : [],
    );
    const inferred = inferFacts({ title: str(item.title), company: name, location, description });
    return {
      candidate: {
        sourceId: ASHBY_SOURCE,
        // respostas reais trazem id (UUID); sem ele, cai no último segmento da jobUrl
        externalId: str(item.id) ?? jobUrl?.split(/[?#]/)[0]?.split("/").filter(Boolean).pop(),
        company: name,
        title: item.title,
        url: jobUrl,
        description,
      },
      // isRemote não decide o modo (também é true em híbridas)
      facts: compact({
        seniority: inferred.seniority,
        location,
        workMode: parseWorkMode(item.workplaceType) ?? inferred.workMode,
        salaryMax: salaryMax(item.compensation),
        postedAt: toIso(item.publishedAt),
      }),
    };
  });
}

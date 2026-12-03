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

export const LEVER_SOURCE = "lever";

const PERIODS: Record<string, "month" | "year"> = {
  "per-month-salary": "month",
  "per-year-salary": "year",
};

function salaryMax(range: unknown) {
  if (!isRecord(range)) return undefined;
  const amount = num(range.max);
  const currency = str(range.currency);
  const period = typeof range.interval === "string" ? PERIODS[range.interval] : undefined;
  return amount !== undefined && amount > 0 && currency && period
    ? { amount, currency, period }
    : undefined;
}

/** Junta descrição e listas (requisitos ficam em lists[]) sem perder conteúdo. */
function describe(item: Record<string, unknown>): string | undefined {
  const lists = Array.isArray(item.lists)
    ? item.lists.filter(isRecord).flatMap((l) => [str(l.text), str(l.content)])
    : [];
  const parts = [
    str(item.descriptionPlain) ?? str(item.description),
    ...lists,
    str(item.additionalPlain) ?? str(item.additional),
  ];
  return parts.filter((p) => p !== undefined).join("\n\n") || undefined;
}

export async function fetchLever(
  company: string,
  options: ConnectorOptions = {},
): Promise<DiscoveryResult> {
  const url = `https://api.lever.co/v0/postings/${assertId(company)}?mode=json`;
  return collect(await getJson(url, options), (item) => ({
    candidate: {
      sourceId: LEVER_SOURCE,
      externalId: item.id,
      company: str(options.company) ?? company,
      title: item.text,
      url: item.hostedUrl,
      description: describe(item),
    },
    facts: compact({
      location: isRecord(item.categories)
        ? joinLocations(item.categories.location, item.categories.allLocations)
        : undefined,
      workMode: parseWorkMode(item.workplaceType),
      salaryMax: salaryMax(item.salaryRange),
      postedAt: toIso(item.createdAt),
    }),
  }));
}

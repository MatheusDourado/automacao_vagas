import {
  type ConnectorOptions,
  collect,
  compact,
  type DiscoveryResult,
  getText,
  str,
  toIso,
} from "./common.ts";
import { inferFacts } from "./heuristics.ts";
import { parseRssItems } from "./rss.ts";

export const WEWORKREMOTELY_SOURCE = "weworkremotely";

const BOARDS = new Set([
  "remote-full-stack-programming-jobs",
  "remote-back-end-programming-jobs",
  "remote-front-end-programming-jobs",
]);

/**
 * Título "Empresa: Cargo" (separa no primeiro ": "). Todas as vagas são remotas; `<region>` só é
 * registrada em location (não elimina aqui).
 */
export async function fetchWeworkremotely(
  board: string,
  options: ConnectorOptions = {},
): Promise<DiscoveryResult> {
  if (!BOARDS.has(board)) throw new Error(`board inválido: ${JSON.stringify(board)}`);
  const xml = await getText(`https://weworkremotely.com/categories/${board}.rss`, options);
  return collect(parseRssItems(xml), (item) => {
    const full = str(item.title);
    const at = full?.indexOf(": ") ?? -1;
    const company = (at > 0 ? str(full?.slice(0, at)) : undefined) ?? str(options.company);
    const title = at > 0 ? str(full?.slice(at + 2)) : full;
    const location = str(item.region);
    const url = str(item.link) ?? str(item.guid);
    const description = str(item.description);
    const inferred = inferFacts({ title, company, location, description });
    return {
      candidate: {
        sourceId: WEWORKREMOTELY_SOURCE,
        externalId: str(item.guid) ?? url,
        company,
        title,
        url,
        description,
      },
      facts: compact({
        seniority: inferred.seniority,
        location,
        workMode: "remote",
        postedAt: toIso(item.pubDate),
      }),
    };
  });
}

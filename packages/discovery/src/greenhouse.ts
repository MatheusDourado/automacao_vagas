import {
  assertId,
  type ConnectorOptions,
  collect,
  compact,
  type DiscoveryResult,
  getJson,
  isRecord,
  str,
  toIso,
} from "./common.ts";
import { inferFacts } from "./heuristics.ts";

export const GREENHOUSE_SOURCE = "greenhouse";

export async function fetchGreenhouse(
  board: string,
  options: ConnectorOptions = {},
): Promise<DiscoveryResult> {
  const url = `https://boards-api.greenhouse.io/v1/boards/${assertId(board)}/jobs?content=true`;
  const body = await getJson(url, options);
  return collect(isRecord(body) ? body.jobs : undefined, (item) => {
    const company = str(options.company) ?? str(item.company_name) ?? board;
    const location = isRecord(item.location) ? str(item.location.name) : undefined;
    return {
      candidate: {
        sourceId: GREENHOUSE_SOURCE,
        externalId: item.id === undefined ? undefined : String(item.id),
        company,
        title: item.title,
        url: item.absolute_url,
        description: item.content, // HTML escapado, preservado como veio
      },
      facts: compact({
        ...inferFacts({
          title: str(item.title),
          company,
          location,
          description: str(item.content),
        }),
        location,
        // sem fallback para updated_at: vaga antiga editada pareceria recente
        postedAt: toIso(item.first_published),
      }),
    };
  });
}

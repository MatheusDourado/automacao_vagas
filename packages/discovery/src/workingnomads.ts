import {
  assertAllBoard,
  type ConnectorOptions,
  collect,
  compact,
  type DiscoveryResult,
  getJson,
  str,
  toIso,
} from "./common.ts";
import { inferFacts } from "./heuristics.ts";

export const WORKINGNOMADS_SOURCE = "workingnomads";

/** Working Nomads é só de vagas remotas; `location` é a restrição de região. Todas as categorias. */
export async function fetchWorkingNomads(
  board: string,
  options: ConnectorOptions = {},
): Promise<DiscoveryResult> {
  assertAllBoard(board);
  const body = await getJson("https://www.workingnomads.com/api/exposed_jobs/", options);
  return collect(body, (item) => {
    const name = str(item.company_name) ?? str(options.company);
    const extra = [str(item.category_name), str(item.tags)].filter((p) => p !== undefined);
    // categoria e tags entram na descrição para o inferFacts e os filtros verem a stack
    const description = [
      str(item.description),
      extra.length ? `Tags: ${extra.join(", ")}` : undefined,
    ]
      .filter((p) => p !== undefined)
      .join("\n\n");
    const title = str(item.title);
    const location = str(item.location);
    const inferred = inferFacts({ title, company: name, location, description });
    return {
      candidate: {
        sourceId: WORKINGNOMADS_SOURCE,
        externalId: str(item.url), // sem id próprio; a URL /job/go/<id>/ é estável
        company: name,
        title,
        url: item.url,
        description: description || undefined,
      },
      facts: compact({
        seniority: inferred.seniority,
        location,
        workMode: "remote",
        postedAt: toIso(item.pub_date),
      }),
    };
  });
}

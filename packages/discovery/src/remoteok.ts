import {
  assertAllBoard,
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

export const REMOTEOK_SOURCE = "remoteok";

/**
 * Remote OK é só de vagas remotas; `location` é a restrição de região. salary_min/max não
 * trazem período na API, então o salário fica sem fato (nunca eliminar por dado ambíguo).
 */
export async function fetchRemoteOk(
  board: string,
  options: ConnectorOptions = {},
): Promise<DiscoveryResult> {
  assertAllBoard(board);
  const body = await getJson("https://remoteok.com/api", options);
  // o primeiro elemento é o aviso legal (`legal`), não uma vaga
  const jobs = Array.isArray(body) ? body.filter((x) => !(isRecord(x) && "legal" in x)) : body;
  return collect(jobs, (item) => {
    const name = str(item.company) ?? str(options.company);
    const tags = Array.isArray(item.tags) ? item.tags.map(str).filter((t) => t !== undefined) : [];
    // tags entram na descrição para o inferFacts e os filtros verem a stack
    const description = [
      str(item.description),
      tags.length ? `Tags: ${tags.join(", ")}` : undefined,
    ]
      .filter((p) => p !== undefined)
      .join("\n\n");
    const title = str(item.position);
    const location = str(item.location);
    const inferred = inferFacts({ title, company: name, location, description });
    return {
      candidate: {
        sourceId: REMOTEOK_SOURCE,
        externalId: str(item.id),
        company: name,
        title,
        url: item.url, // o aviso exige link de volta e menção ao Remote OK
        description: description || undefined,
      },
      facts: compact({
        seniority: inferred.seniority,
        location,
        workMode: "remote",
        postedAt: toIso(item.date),
      }),
    };
  });
}

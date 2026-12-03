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

export const PROGRAMATHOR_SOURCE = "programathor";

const BOARDS = new Set(["jobs"]);
const FALLBACK_COMPANY = "ProgramaThor";

/** "Vaga: Título #Sênior #Mobile" -> "Título". Hashtags não são usadas: divergem do título (ex.: "Lead" com #Júnior). */
const cleanTitle = (title: string | undefined) => {
  const t = title?.replace(/^Vaga:\s*/i, "");
  // corte linear no primeiro " #tag" (regex com repetição aninhada travaria com muitas hashtags)
  const i = t?.search(/\s#[^\s#]/) ?? -1;
  return (i >= 0 ? t?.slice(0, i) : t)?.trim();
};

/** O feed não traz empresa, local nem modalidade em campos estruturados; só título, link e data do item. */
export async function fetchProgramathor(
  board: string,
  options: ConnectorOptions = {},
): Promise<DiscoveryResult> {
  if (!BOARDS.has(board)) throw new Error(`board inválido: ${JSON.stringify(board)}`);
  const items = parseRssItems(await getText("https://programathor.com.br/jobs.rss", options));
  return collect(items, (item) => {
    const company = str(options.company) ?? FALLBACK_COMPANY;
    const title = cleanTitle(str(item.title));
    // utm_* do feed só rastreiam a origem; sem eles o link é estável como externalId
    const url = str(item.link)?.replace(/\?.*$/, "");
    const description = str(item.description);
    const inferred = inferFacts({ title, company, description });
    return {
      candidate: {
        sourceId: PROGRAMATHOR_SOURCE,
        externalId: url,
        company,
        title,
        url,
        description,
      },
      facts: compact({ ...inferred, postedAt: toIso(item.pubDate) }),
    };
  });
}

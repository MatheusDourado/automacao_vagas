import {
  type ConnectorOptions,
  collect,
  compact,
  type DiscoveryResult,
  getPortal,
  htmlToText,
  isRecord,
  parseWorkMode,
  str,
  toIso,
} from "./common.ts";
import { inferFacts } from "./heuristics.ts";

export const GUPY_SOURCE = "gupy";

const NEXT_DATA = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/;
const TERM = /^[a-z0-9 -]+$/i;

/**
 * Board = termo de busca. O portal renderiza só a 1ª página (12 vagas): `offset` na URL é
 * ignorado pelo servidor (verificado em 03/12/2026), então há uma única requisição por termo.
 * Endpoint não documentado: se o formato mudar, o erro abaixo vira erro da fonte.
 */
export async function fetchGupy(
  board: string,
  options: ConnectorOptions = {},
): Promise<DiscoveryResult> {
  if (!TERM.test(board)) throw new Error(`termo gupy inválido: ${JSON.stringify(board)}`);
  const html = await getPortal(
    `https://portal.gupy.io/job-search/term=${encodeURIComponent(board)}`,
    options,
    "text/html",
  );
  const raw = NEXT_DATA.exec(html)?.[1];
  if (!raw) throw new Error("gupy: __NEXT_DATA__ ausente (formato do portal mudou?)");
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("gupy: __NEXT_DATA__ não é JSON válido");
  }
  const list = (data as { props?: { pageProps?: { initialJobList?: unknown } } })?.props?.pageProps
    ?.initialJobList;
  const jobs = isRecord(list) ? list.data : undefined;
  if (!Array.isArray(jobs))
    throw new Error("gupy: lista de vagas ausente (formato do portal mudou?)");
  return collect(jobs, (item) => {
    const id = item.id === undefined ? undefined : String(item.id);
    const title = str(item.name);
    const company = str(item.careerPageName) ?? str(options.company);
    const description = str(item.description) ? htmlToText(String(item.description)) : title;
    const location = [str(item.city), str(item.state)].filter(Boolean).join(", ") || undefined;
    const inferred = inferFacts({ title, company, location, description });
    return {
      candidate: {
        sourceId: GUPY_SOURCE,
        externalId: id,
        company,
        title,
        url: str(item.jobUrl),
        description,
      },
      facts: compact({
        ...inferred,
        location,
        workMode: parseWorkMode(item.workplaceType) ?? inferred.workMode,
        postedAt: toIso(item.publishedDate),
      }),
    };
  });
}

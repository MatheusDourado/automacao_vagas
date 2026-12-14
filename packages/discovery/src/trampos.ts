import {
  type ConnectorOptions,
  collect,
  compact,
  type DiscoveryResult,
  getPortal,
  htmlToText,
  isRecord,
  pause,
  str,
  toIso,
} from "./common.ts";
import { inferFacts } from "./heuristics.ts";

export const TRAMPOS_SOURCE = "trampos";

const API = "https://trampos.co/api/v2/opportunities";
const MAX_PAGES = 15;
const TECH_CATEGORIES = new Set(["ti"]);
const TECH_TITLE =
  /desenvolvedor|developer|programador|engenheir[oa]\W*(a\W*)? de (software|dados|plataforma|machine)|\bfront|\bback|full\W?stack|\bmobile\b|\bdevops\b|\bsre\b|\bqa\b|cientista de dados|analista de (sistemas|desenvolvimento|dados|testes|qualidade)|tech lead|\bdados\b/i;

const isTech = (o: Record<string, unknown>) =>
  TECH_CATEGORIES.has(str(o.category_slug) ?? "") || TECH_TITLE.test(str(o.name) ?? "");

async function getApi(url: string, options: ConnectorOptions): Promise<Record<string, unknown>> {
  const body: unknown = JSON.parse(await getPortal(url, options, "application/json"));
  if (!isRecord(body)) throw new Error("trampos: resposta inesperada (formato mudou?)");
  return body;
}

/**
 * Lista paginada (até 15 páginas), filtra vagas de tecnologia pelo título/categoria ANTES de
 * buscar o detalhe (descrição, home_office, regime). API não documentada: pode mudar.
 */
export async function fetchTrampos(
  board: string,
  options: ConnectorOptions = {},
): Promise<DiscoveryResult> {
  if (board !== "all") throw new Error(`board inválido (use "all"): ${JSON.stringify(board)}`);
  const tech: Record<string, unknown>[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    if (page > 1) await pause(options);
    const body = await getApi(`${API}?page=${page}`, options);
    if (!Array.isArray(body.opportunities))
      throw new Error("trampos: lista de vagas ausente (formato mudou?)");
    tech.push(...body.opportunities.filter(isRecord).filter(isTech));
    const total = isRecord(body.pagination) ? Number(body.pagination.total_pages) : page;
    if (body.opportunities.length === 0 || page >= total) break;
  }
  const details: Record<string, unknown>[] = [];
  const failures: { index: number; reason: string; raw: unknown }[] = [];
  for (const [index, o] of tech.entries()) {
    const id = String(o.id);
    if (!/^\d+$/.test(id)) continue;
    await pause(options);
    try {
      const d = (await getApi(`${API}/${id}`, options)).opportunity;
      if (!isRecord(d)) throw new Error("trampos: detalhe ausente");
      details.push({ ...o, ...d });
    } catch (e) {
      failures.push({ index, reason: e instanceof Error ? e.message : String(e), raw: id });
    }
  }
  const result = collect(details, (item) => {
    const id = String(item.id);
    const title = str(item.name);
    const org = isRecord(item.company) ? str(item.company.name) : undefined;
    const company = str(item.custom_company_name) ?? org ?? str(options.company);
    const text = [item.description, item.prerequisite, item.desirable, item.other_info]
      .flatMap((p) => (str(p) ? [htmlToText(String(p))] : []))
      .join("\n\n");
    const description = text || title;
    const location = [str(item.city), str(item.state)].filter(Boolean).join(", ") || undefined;
    const inferred = inferFacts({ title, company, location, description });
    const workMode =
      item.home_office === true ? "remote" : item.hybrid === true ? "hybrid" : undefined;
    const regime = str(item.regime)?.toLowerCase();
    return {
      candidate: {
        sourceId: TRAMPOS_SOURCE,
        externalId: id,
        company,
        title,
        url: `https://trampos.co/oportunidades/${id}`,
        description,
      },
      facts: compact({
        ...inferred,
        location,
        workMode: workMode ?? inferred.workMode,
        contractType: regime === "clt" || regime === "pj" ? regime : undefined,
        postedAt: toIso(item.published_at),
      }),
    };
  });
  result.rejected.push(...failures);
  return result;
}

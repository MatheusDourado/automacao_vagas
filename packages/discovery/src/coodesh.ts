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

export const COODESH_SOURCE = "coodesh";

const SITEMAP = "https://coodesh.com/sitemaps/jobs.xml";
const MAX_PAGES = 40;
const MAX_AGE_DAYS = 30;
const LOC = /<loc>(https:\/\/coodesh\.com\/jobs\/[^<\s]+)<\/loc>\s*<lastmod>([^<\s]+)<\/lastmod>/g;
const LD_JSON = /<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g;

/** Primeiro JobPosting dos blocos JSON-LD (direto ou dentro de @graph). */
function findJobPosting(html: string): Record<string, unknown> | undefined {
  for (const [, body] of html.matchAll(LD_JSON)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(body ?? "");
    } catch {
      continue;
    }
    const nodes = isRecord(parsed) && Array.isArray(parsed["@graph"]) ? parsed["@graph"] : [parsed];
    const job = nodes.find((n) => isRecord(n) && n["@type"] === "JobPosting");
    if (isRecord(job)) return job;
  }
  return undefined;
}

function location(job: Record<string, unknown>): string | undefined {
  const place = Array.isArray(job.jobLocation) ? job.jobLocation[0] : job.jobLocation;
  const address = isRecord(place) && isRecord(place.address) ? place.address : undefined;
  const parts = [str(address?.addressLocality), str(address?.addressRegion)].filter(Boolean);
  if (parts.length > 0) return parts.join(", ");
  const req = Array.isArray(job.applicantLocationRequirements)
    ? job.applicantLocationRequirements[0]
    : job.applicantLocationRequirements;
  return isRecord(req) ? str(req.name) : undefined;
}

/**
 * Sitemap de vagas + uma página por vaga (JSON-LD). Cortesia: só vagas com lastmod nos
 * últimos 30 dias, mais recentes primeiro, no máximo 40 páginas por execução.
 * shortcut: sem `knownIds` da camada de ingest, vagas já vistas são rebuscadas (o dedupe é no banco).
 */
export async function fetchCoodesh(
  board: string,
  options: ConnectorOptions = {},
): Promise<DiscoveryResult> {
  if (board !== "all") throw new Error(`board inválido (use "all"): ${JSON.stringify(board)}`);
  const sitemap = await getPortal(SITEMAP, options, "application/xml");
  const since = (options.now ?? new Date()).getTime() - MAX_AGE_DAYS * 86_400_000;
  const urls = [...sitemap.matchAll(LOC)]
    .flatMap(([, loc, lastmod]) =>
      loc && lastmod && Date.parse(lastmod) >= since ? [{ loc, lastmod }] : [],
    )
    .sort((a, b) => b.lastmod.localeCompare(a.lastmod))
    .slice(0, MAX_PAGES);
  if (urls.length === 0 && !sitemap.includes("<urlset"))
    throw new Error("coodesh: sitemap inesperado (formato mudou?)");
  const postings: Record<string, unknown>[] = [];
  const failures: { index: number; reason: string; raw: unknown }[] = [];
  for (const [index, { loc }] of urls.entries()) {
    await pause(options);
    try {
      const posting = findJobPosting(await getPortal(loc, options, "text/html"));
      if (posting) postings.push({ ...posting, __url: loc });
      else failures.push({ index, reason: "JobPosting ausente", raw: loc });
    } catch (e) {
      failures.push({ index, reason: e instanceof Error ? e.message : String(e), raw: loc });
    }
  }
  const now = options.now ?? new Date();
  const open = postings.filter((p) => {
    const until = typeof p.validThrough === "string" ? Date.parse(p.validThrough) : NaN;
    return Number.isNaN(until) || until >= now.getTime();
  });
  const result = collect(open, (item) => {
    const org = isRecord(item.hiringOrganization) ? item.hiringOrganization : undefined;
    const title = str(item.title);
    const company = str(org?.name) ?? str(options.company);
    const url = str(item.__url);
    const description = str(item.description) ? htmlToText(String(item.description)) : title;
    const place = location(item);
    const inferred = inferFacts({ title, company, location: place, description });
    return {
      candidate: { sourceId: COODESH_SOURCE, externalId: url, company, title, url, description },
      facts: compact({
        ...inferred,
        location: place,
        workMode: item.jobLocationType === "TELECOMMUTE" ? "remote" : inferred.workMode,
        postedAt: toIso(item.datePosted),
      }),
    };
  });
  result.rejected.push(...failures);
  return result;
}

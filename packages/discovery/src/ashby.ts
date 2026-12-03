import {
  assertId,
  type ConnectorOptions,
  collect,
  compact,
  type DiscoveryResult,
  getJson,
  isRecord,
  parseWorkMode,
  str,
  toIso,
} from "./common.ts";

export const ASHBY_SOURCE = "ashby";

export async function fetchAshby(
  board: string,
  options: ConnectorOptions = {},
): Promise<DiscoveryResult> {
  const url = `https://api.ashbyhq.com/posting-api/job-board/${assertId(board)}?includeCompensation=true`;
  const body = await getJson(url, options);
  return collect(isRecord(body) ? body.jobs : undefined, (item) => {
    const jobUrl = str(item.jobUrl);
    return {
      candidate: {
        sourceId: ASHBY_SOURCE,
        // a API documentada não tem id; usa o último segmento da jobUrl
        externalId: jobUrl?.split(/[?#]/)[0]?.split("/").filter(Boolean).pop(),
        company: board,
        title: item.title,
        url: jobUrl,
        description: str(item.descriptionPlain) ?? str(item.descriptionHtml),
      },
      // isRemote não decide o modo (também é true em híbridas); salário não é estruturado
      facts: compact({
        location: str(item.location),
        workMode: parseWorkMode(item.workplaceType),
        postedAt: toIso(item.publishedAt),
      }),
    };
  });
}

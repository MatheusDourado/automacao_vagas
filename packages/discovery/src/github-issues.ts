import {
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

export const GITHUB_ISSUES_SOURCE = "github-issues";

const USER_AGENT = "careerops-bot (+https://github.com/MatheusDourado/automacao_vagas)";
const PER_PAGE = 100;
const MAX_PAGES = 2;
const BOARD = /^[\w.-]+\/[\w.-]+$/;

// Rótulos dos boards (frontendbr, backend-br, react-brasil) sem emoji/acento, em minúsculas.
const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}+#.\s-]/gu, "")
    .trim()
    .toLowerCase();

const WORK_MODES: Record<string, string> = {
  remoto: "remote",
  hibrido: "hybrid",
  presencial: "onsite",
};
const SENIORITY: Record<string, string> = { pleno: "pleno", senior: "senior" };
const CONTRACT: Record<string, string> = { clt: "clt", pj: "pj" };

/** Valor único do mapa entre os rótulos; zero ou conflito (ex.: Pleno + Sênior) = undefined. */
function fromLabels<T extends string>(labels: string[], map: Record<string, T>): T | undefined {
  const found = new Set(labels.flatMap((l) => (map[l] ? [map[l]] : [])));
  return found.size === 1 ? [...found][0] : undefined;
}

const MODE_TAG = /remot|hibrid|presencial|hybrid|onsite/;

/** Cidade/UF da primeira tag "[...]" do título; ignora tags de modalidade e listas ("A ou B"). */
function tagLocation(title: string): string | undefined {
  const tag = /^\s*\[([^\]]+)\]/.exec(title)?.[1]?.trim();
  return tag && !MODE_TAG.test(fold(tag)) && !/\s(ou|or|e)\s/i.test(tag) ? tag : undefined;
}

/** Empresa só em "... na Empresa" ou "... @ Empresa" no fim do título; nome começa em maiúscula/dígito. */
function titleCompany(title: string): string | undefined {
  const body = title.replace(/^\s*(\[[^\]]*\]\s*)+/, "");
  const m = /\s(?:na|@)\s+([^|]+?)\s*(?:\|.*)?$/.exec(body);
  const name = m?.[1]?.trim();
  return name && /^[\p{Lu}\d]/u.test(name) && name.split(/\s+/).length <= 4 ? name : undefined;
}

/** Uma página por requisição; para quando a página vem incompleta (limite de MAX_PAGES). */
async function fetchPages(repo: string, options: ConnectorOptions): Promise<unknown[]> {
  const base = options.fetch ?? globalThis.fetch;
  const withHeaders: typeof globalThis.fetch = (input, init) =>
    base(input, {
      ...init,
      headers: {
        ...init?.headers,
        "user-agent": USER_AGENT,
        accept: "application/vnd.github+json",
      },
    });
  const items: unknown[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const url = `https://api.github.com/repos/${repo}/issues?state=open&per_page=${PER_PAGE}&page=${page}`;
    const body = await getJson(url, { ...options, fetch: withHeaders });
    if (!Array.isArray(body)) throw new Error("resposta da API não contém a lista esperada");
    items.push(...body);
    if (body.length < PER_PAGE) break;
  }
  return items;
}

const labelNames = (item: Record<string, unknown>): string[] =>
  (Array.isArray(item.labels) ? item.labels : [])
    .map((l) => (isRecord(l) ? str(l.name) : typeof l === "string" ? l : undefined))
    .flatMap((n) => (n ? [fold(n)] : []));

export async function fetchGithubIssues(
  board: string,
  options: ConnectorOptions = {},
): Promise<DiscoveryResult> {
  if (!BOARD.test(board) || board.split("/").some((p) => /^\.+$/.test(p))) {
    throw new Error(`board github-issues inválido: ${JSON.stringify(board)}`);
  }
  // pull requests e issues de regras/avisos (label "Avisos" ou título "[PT-BR]/[EN-US] ...") não são vagas
  const notVacancy = (i: unknown) =>
    isRecord(i) &&
    (i.pull_request !== undefined ||
      labelNames(i).includes("avisos") ||
      /^\s*\[(pt-br|en-us)\]/i.test(str(i.title) ?? ""));
  const issues = (await fetchPages(board, options)).filter((i) => !notVacancy(i));
  return collect(issues, (item) => {
    const title = str(item.title);
    const labels = labelNames(item);
    const company = titleCompany(title ?? "") ?? str(options.company) ?? board;
    const location = tagLocation(title ?? "");
    const description = str(item.body) ?? title; // sem corpo, a vaga continua válida
    const inferred = inferFacts({ title, company, location, description });
    return {
      candidate: {
        sourceId: GITHUB_ISSUES_SOURCE,
        externalId: item.html_url,
        company,
        title,
        url: item.html_url,
        description,
      },
      facts: compact({
        seniority: fromLabels(labels, SENIORITY) ?? inferred.seniority,
        location,
        workMode: fromLabels(labels, WORK_MODES) ?? inferred.workMode,
        contractType: fromLabels(labels, CONTRACT),
        postedAt: toIso(item.created_at),
      }),
    };
  });
}

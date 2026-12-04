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
// Júnior/Estágio são prova explícita (label estruturado); a inferência por título não os produz.
const SENIORITY: Record<string, string> = {
  pleno: "pleno",
  senior: "senior",
  junior: "junior",
  estagio: "junior",
};
const CONTRACT: Record<string, string> = { clt: "clt", pj: "pj" };

/**
 * Valor do mapa entre os rótulos. Sem rótulo = undefined (inferFacts pode preencher);
 * rótulos em conflito = null (o fato fica sem valor, sem inferência).
 */
function fromLabels<T extends string>(
  labels: string[],
  map: Record<string, T>,
): T | null | undefined {
  const found = new Set(labels.flatMap((l) => (map[l] ? [map[l]] : [])));
  return found.size === 0 ? undefined : found.size === 1 ? [...found][0] : null;
}

const MODE_TAG = /remot|hibrid|presencial|hybrid|onsite/;

/** Cidade/UF da primeira tag "[...]" do título; ignora tags de modalidade e listas ("A ou B"). */
function tagLocation(title: string): string | undefined {
  const tag = /^\s*\[([^\]]+)\]/.exec(title)?.[1]?.trim();
  return tag && !MODE_TAG.test(fold(tag)) && !/\s(ou|or|e)\s/i.test(tag) ? tag : undefined;
}

const NOT_COMPANY =
  /^(área|area|time|equipe|empresa|vaga|projeto|plataforma|squad|remoto|remote|híbrido|hibrido|hybrid|presencial|onsite|pj|clt|júnior|junior|pleno|sênior|senior|são|sao|rio|belo|porto|brasil|brazil)$/i;

/** Empresa só no ÚLTIMO "na X", "@ X" ou " - X" do título; nome em maiúscula/dígito, até 4 palavras. */
function titleCompany(title: string): string | undefined {
  const body = title.replace(/^\s*(\[[^\]]*\]\s*)+/, "");
  // "... na X", "... @ X" or a trailing "... - X" (spaced dash, so "Front-end" is not split)
  const m = /^.*\s(?:na|@|[-–—])\s+([^|]+?)\s*(?:\|.*)?$/.exec(body);
  const name = m?.[1]?.trim();
  const words = name?.split(/\s+/) ?? [];
  return name && /^[\p{Lu}\d]/u.test(name) && words.length <= 4 && !NOT_COMPANY.test(words[0] ?? "")
    ? name
    : undefined;
}

/** Uma página por requisição; para quando a página vem incompleta (limite de MAX_PAGES). */
async function fetchPages(repo: string, options: ConnectorOptions): Promise<unknown[]> {
  const items: unknown[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const url = `https://api.github.com/repos/${repo}/issues?state=open&per_page=${PER_PAGE}&page=${page}`;
    const body = await getJson(url, options);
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
    // rótulo presente (mesmo em conflito) vale mais que a inferência; ausente deixa inferFacts preencher
    const pick = <T>(fromLabel: T | null | undefined, inferredValue: T | undefined) =>
      fromLabel === undefined ? inferredValue : (fromLabel ?? undefined);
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
        seniority: pick(fromLabels(labels, SENIORITY), inferred.seniority),
        location,
        workMode: pick(fromLabels(labels, WORK_MODES), inferred.workMode),
        contractType: pick(fromLabels(labels, CONTRACT), undefined),
        postedAt: toIso(item.created_at),
      }),
    };
  });
}

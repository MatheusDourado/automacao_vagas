import { type JobFacts, jobFactsSchema, type RawJob, rawJobSchema } from "@careerops/contracts";

export interface DiscoveredJob {
  job: RawJob;
  facts: JobFacts;
}

export interface RejectedItem {
  index: number;
  reason: string;
  raw: unknown;
}

export interface DiscoveryResult {
  accepted: DiscoveredJob[];
  rejected: RejectedItem[];
}

export interface ConnectorOptions {
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
  /** Nome de exibição (ex.: config/sources.json); tem precedência sobre o da API e o token do board. */
  company?: string;
  /** Pausa entre requisições do mesmo conector (portais com várias chamadas); padrão 1000 ms, 0 nos testes. */
  delayMs?: number;
  /** Relógio injetável (janela de lastmod do coodesh). */
  now?: Date;
}

export const DEFAULT_TIMEOUT_MS = 15_000;
export const USER_AGENT = "careerops-bot (+https://github.com/MatheusDourado/automacao_vagas)";

/** GET JSON público sem autenticação; HTTP não-2xx, timeout e JSON inválido viram erro. */
export async function getJson(url: string, options: ConnectorOptions): Promise<unknown> {
  const doFetch = options.fetch ?? globalThis.fetch;
  const response = await doFetch(url, {
    headers: { accept: "application/json", "user-agent": USER_AGENT },
    signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} em ${url}`);
  return response.json();
}

/** GET de feed RSS/XML público (texto); mesmas regras de timeout e erro de getJson. */
export async function getText(url: string, options: ConnectorOptions): Promise<string> {
  const doFetch = options.fetch ?? globalThis.fetch;
  const response = await doFetch(url, {
    headers: {
      accept: "application/rss+xml, application/xml",
      "user-agent": USER_AGENT,
    },
    signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} em ${url}`);
  return response.text();
}

export const PORTAL_USER_AGENT = "careerops-personal/0.1";

/** GET público de portal (HTML/JSON) com o User-Agent dos portais; mesmas regras de timeout e erro. */
export async function getPortal(
  url: string,
  options: ConnectorOptions,
  accept: string,
): Promise<string> {
  const doFetch = options.fetch ?? globalThis.fetch;
  const response = await doFetch(url, {
    headers: { accept, "user-agent": PORTAL_USER_AGENT },
    signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} em ${url}`);
  return response.text();
}

export const pause = (options: ConnectorOptions): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, options.delayMs ?? 1000));

const HTML_ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  "#39": "'",
};

/** HTML -> texto: quebras para blocos, tags removidas, entidades comuns decodificadas. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(br|\/p|\/li|\/div|\/h\d)[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#?\w+);/g, (m, e: string) => HTML_ENTITIES[e.toLowerCase()] ?? m)
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export const str = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value : undefined;

export const num = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

/** Local principal + extras, sem repetição, separados por " | "; undefined se não houver nenhum. */
export function joinLocations(primary: unknown, others: unknown): string | undefined {
  const extra = Array.isArray(others) ? others : [];
  const all = [...new Set([primary, ...extra].map(str).filter((l) => l !== undefined))];
  return all.length > 0 ? all.join(" | ") : undefined;
}

/** Remove chaves undefined (exactOptionalPropertyTypes). */
export function compact<T extends object>(value: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as never;
}

export function parseWorkMode(value: unknown): JobFacts["workMode"] {
  const normalized = str(value)
    ?.toLowerCase()
    .replace(/[\s_-]/g, "");
  if (normalized === "remote" || normalized === "hybrid" || normalized === "onsite") {
    return normalized;
  }
  return undefined;
}

/** Aceita string de data ou epoch em ms; devolve ISO UTC ou undefined se inválido. */
export function toIso(value: unknown): string | undefined {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  const date = new Date(value);
  const year = date.getUTCFullYear();
  // ano fora de 0-9999 geraria ISO que jobFactsSchema recusa; omite o fato
  return Number.isNaN(year) || year < 0 || year > 9999 ? undefined : date.toISOString();
}

const ID_PATTERN = /^[A-Za-z0-9_-]+$/;

/** Evita montar URL com id que escape do caminho esperado. */
export function assertId(id: string): string {
  if (!ID_PATTERN.test(id)) throw new Error(`id de board/empresa inválido: ${JSON.stringify(id)}`);
  return id;
}

/** Feed único de agregador: só o board "all" é aceito; a URL nunca vem do argumento. */
export function assertAllBoard(board: string): void {
  if (board !== "all") throw new Error(`board inválido (use "all"): ${JSON.stringify(board)}`);
}

/** Valida cada item com rawJobSchema; item inválido é reportado, nunca derruba o lote. */
export function collect(
  items: unknown,
  map: (item: Record<string, unknown>) => { candidate: unknown; facts: unknown },
): DiscoveryResult {
  const result: DiscoveryResult = { accepted: [], rejected: [] };
  if (!Array.isArray(items)) throw new Error("resposta da API não contém a lista esperada");
  items.forEach((raw, index) => {
    if (!isRecord(raw)) {
      result.rejected.push({ index, reason: "item não é um objeto", raw });
      return;
    }
    const { candidate, facts } = map(raw);
    const job = rawJobSchema.safeParse(candidate);
    const parsedFacts = jobFactsSchema.safeParse(facts);
    if (job.success && parsedFacts.success) {
      result.accepted.push({ job: job.data, facts: parsedFacts.data });
      return;
    }
    const issues = [job, parsedFacts].flatMap((r) => (r.success ? [] : r.error.issues));
    const reason = issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    result.rejected.push({ index, reason, raw });
  });
  return result;
}

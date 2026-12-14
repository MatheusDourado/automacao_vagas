import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { jobFactsSchema, rawJobSchema } from "@careerops/contracts";
import { isBrazilLocation } from "./brazil.ts";
import { compact, type DiscoveryResult } from "./common.ts";
import { inferFacts } from "./heuristics.ts";

export const EMAIL_ALERTS_SOURCE = "email-alerts";
const MAX_MESSAGES = 200;
const FS = String.fromCharCode(31);
const RS = String.fromCharCode(30);

export interface AlertMessage {
  id: string;
  sender: string;
  subject: string;
  date: Date;
  content: string;
}
type Exec = typeof execFileSync;

// O `content` do Mail.app descarta as URLs; por isso lê-se o `source` (MIME) e extrai-se o texto.
// Valores chegam por argv (dias, depois padrões de remetente), nunca interpolados no script.
const SCRIPT = `on run argv
  set cutoff to (current date) - ((item 1 of argv) as integer) * days
  set pats to rest of argv
  set fs to (ASCII character 31)
  set rs to (ASCII character 30)
  set out to ""
  set n to 0
  tell application "Mail"
    set boxes to {inbox}
    try
      set end of boxes to mailbox "[Gmail]/Todos os e-mails" of account "Google"
    end try
    repeat with b in boxes
      repeat with p in pats
        -- filtro no servidor do Mail: só mensagens do remetente têm o corpo lido
        set msgs to (messages of b whose date received ≥ cutoff and sender contains (contents of p))
        repeat with m in msgs
          if n < ${MAX_MESSAGES} then
            set d to date received of m
            set stamp to ((year of d) as text) & "-" & ((month of d as integer) as text) & "-" & ((day of d) as text) & "-" & ((time of d) as text)
            set out to out & (id of m as text) & fs & (sender of m) & fs & (subject of m) & fs & stamp & fs & (source of m) & rs
            set n to n + 1
          end if
        end repeat
      end repeat
    end repeat
  end tell
  return out
end run
`;

const decodeBody = (headers: string, body: string): string => {
  const enc = /content-transfer-encoding:\s*(\S+)/i.exec(headers)?.[1]?.toLowerCase();
  const charset = /charset="?([\w-]+)/i.exec(headers)?.[1] ?? "utf-8";
  const bytes =
    enc === "base64"
      ? Buffer.from(body, "base64")
      : enc === "quoted-printable"
        ? Buffer.from(
            body
              .replace(/=\n/g, "")
              .replace(/=([0-9A-F]{2})/gi, (_, h: string) =>
                String.fromCharCode(Number.parseInt(h, 16)),
              ),
            "latin1",
          )
        : Buffer.from(body, "latin1");
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return bytes.toString("utf8");
  }
};

/** Texto da mensagem a partir do MIME cru: parte text/plain; sem ela, o HTML achatado (link vira linha). */
export function plainFromSource(source: string): string {
  const s = source.replace(/\r\n/g, "\n");
  const part = (type: string) =>
    new RegExp(`content-type:\\s*${type}([\\s\\S]*?)\\n\\n([\\s\\S]*?)(?=\\n--|$)`, "i").exec(s);
  const plain = part("text/plain");
  if (plain) return decodeBody(plain[1] ?? "", plain[2] ?? "");
  const html = part("text/html");
  return html
    ? decodeBody(html[1] ?? "", html[2] ?? "")
        .replace(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, "$2\n$1\n")
        .replace(/<\/?(?:p|div|br|tr|li|h\d)[^>]*>/gi, "\n")
        .replace(/<[^>]+>/g, "")
        .replace(/&amp;/g, "&")
    : "";
}

function parseStamp(s: string): Date {
  const [y, mo, d, secs] = s.split("-").map(Number) as [number, number, number, number];
  return new Date(y, mo - 1, d, 0, 0, secs); // hora local do Mac, como o Mail devolve
}

/** Lê do Mail.app só mensagens dos remetentes dados nos últimos `days` dias (máx. 200). */
export function readAlertMessages(
  { days, senders }: { days: number; senders: readonly string[] },
  exec: Exec = execFileSync,
): AlertMessage[] {
  if (!Number.isInteger(days) || days < 1) throw new Error("days deve ser inteiro >= 1");
  if (senders.length === 0) throw new Error("senders vazio: nada a ler");
  let raw: string;
  try {
    raw = String(
      exec("osascript", ["-", String(days), ...senders], {
        input: SCRIPT,
        encoding: "utf8",
        stdio: ["pipe", "pipe", "pipe"],
        timeout: 120_000,
        maxBuffer: 256 * 1024 * 1024, // full MIME of up to 200 messages; Node's 1 MB default throws ENOBUFS
      }),
    );
  } catch (e) {
    const err = e as { stderr?: unknown; message?: string };
    const detail = String(err.stderr || err.message || e).slice(0, 200);
    throw new Error(
      `Mail.app inacessível (aberto? permissão de automação concedida?): ${detail.trim()}`,
    );
  }
  return raw
    .split(RS)
    .filter((r) => r.trim() !== "")
    .filter((r, i, all) => all.indexOf(r) === i) // mesma mensagem em caixa/padrão repetidos
    .slice(0, MAX_MESSAGES)
    .map((r) => {
      const [id = "", sender = "", subject = "", stamp = "", ...rest] = r.split(FS);
      return {
        id: id.trim(),
        sender,
        subject,
        date: parseStamp(stamp.trim()),
        content: plainFromSource(rest.join(FS)),
      };
    });
}

interface Platform {
  /** Padrão global; canon devolve a URL canônica (sem rastreio) ou undefined. */
  re: RegExp;
  canon: (m: RegExpExecArray) => string;
}
const TAIL = String.raw`[^\s<>")\]]*`;
const PLATFORMS: Record<string, Platform> = {
  linkedin: {
    re: new RegExp(
      String.raw`https?://(?:[\w-]+\.)?linkedin\.com/(?:comm/)?jobs/view/(?:[^\s/?]*-)?(\d+)${TAIL}`,
      "gi",
    ),
    canon: (m) => `https://www.linkedin.com/jobs/view/${m[1]}`,
  },
  indeed: {
    re: new RegExp(
      String.raw`https?://(?:[\w-]+\.)*indeed(?:email)?\.com(?:\.br)?/[^\s<>")\]]*?[?&;]jk=([0-9a-f]+)${TAIL}`,
      "gi",
    ),
    canon: (m) => `https://www.indeed.com/viewjob?jk=${m[1]}`,
  },
  glassdoor: {
    re: new RegExp(
      String.raw`https?://(?:[\w-]+\.)?glassdoor\.[\w.]+/(job-listing/[^\s?<>")\]]+)${TAIL}`,
      "gi",
    ),
    canon: (m) =>
      `https://www.glassdoor.com/${m[1]}${/[?&]jl=(\d+)/.exec(m[0])?.[0].replace("&", "?") ?? ""}`,
  },
  catho: {
    re: new RegExp(
      String.raw`https?://(?:www\.)?catho\.com\.br/(vagas/[^\s?<>")\]]+)${TAIL}`,
      "gi",
    ),
    canon: (m) => `https://www.catho.com.br/${m[1]}`,
  },
  infojobs: {
    re: new RegExp(
      String.raw`https?://(?:www\.)?infojobs\.com\.br/(vaga-de-[^\s?<>")\]]+)${TAIL}`,
      "gi",
    ),
    canon: (m) => `https://www.infojobs.com.br/${m[1]}`,
  },
  vagascom: {
    re: new RegExp(String.raw`https?://(?:www\.)?vagas\.com\.br/vagas/v(\d+)${TAIL}`, "gi"),
    canon: (m) => `https://www.vagas.com.br/vagas/v${m[1]}`,
  },
  gupy: {
    re: new RegExp(String.raw`https?://([\w-]+)\.gupy\.io/jobs/(\d+)${TAIL}`, "gi"),
    canon: (m) => `https://${(m[1] ?? "").toLowerCase()}.gupy.io/jobs/${m[2]}`,
  },
};
export const EMAIL_ALERT_BOARDS = Object.keys(PLATFORMS);

const LABEL =
  /^(view jobs?|ver vagas?|apply|candidate-se|candidatar|see (all )?jobs|ver todas|saiba mais|easily apply|candidatura simplificada|candidate-se com|recrutando|contratando|actively (recruiting|hiring)|seja um dos primeiros|be an early applicant|promovid|promoted|new|nova|novo|\W*)\s*:?\s*$|unsubscribe|cancelar inscri|manage|gerenciar|https?:\/\//i;

/** Últimas linhas úteis antes da URL: [título, empresa, local]; "Empresa · Local" numa linha só é aceito. */
function describe(segment: string) {
  let lines = segment
    .split(/\r?\n/)
    .map((l) => l.replace(/^[\s*>\-• ]+|\s+$/g, ""))
    .filter((l) => l !== "" && l.length <= 120 && !LABEL.test(l))
    .slice(-3);
  const last = lines.at(-1);
  const split = last && /\s[·|•]\s/.test(last) ? last.split(/\s[·|•]\s/) : [];
  if (split.length === 2) lines = [...lines.slice(0, -1), ...split];
  const [title, company, location] = lines.length === 2 ? [...lines, undefined] : lines.slice(-3);
  return title && company ? { title, company, location } : undefined;
}

/** Vagas de uma mensagem; vazio se o formato não é reconhecido. Ancorado em URL de vaga da plataforma. */
export function parseAlert(board: string, msg: AlertMessage): DiscoveryResult["accepted"] {
  const p = PLATFORMS[board];
  if (!p) throw new Error(`plataforma de alerta desconhecida: ${board}`);
  const out: DiscoveryResult["accepted"] = [];
  const seen = new Set<string>();
  let prevEnd = 0;
  for (const m of msg.content.matchAll(new RegExp(p.re))) {
    const url = p.canon(m);
    const start = m.index ?? 0;
    const segment = msg.content.slice(prevEnd, start);
    prevEnd = start + m[0].length;
    if (seen.has(url)) continue;
    const d = describe(segment);
    if (!d) continue;
    seen.add(url);
    const description = [d.title, d.company, d.location].filter(Boolean).join(" · ");
    const job = rawJobSchema.safeParse({
      sourceId: EMAIL_ALERTS_SOURCE,
      externalId: createHash("sha256").update(url).digest("hex").slice(0, 24),
      company: d.company,
      title: d.title,
      url,
      description,
    });
    const facts = jobFactsSchema.safeParse(
      compact({
        ...inferFacts({ title: d.title, company: d.company, location: d.location, description }),
        location: d.location,
        postedAt: Number.isNaN(msg.date.getTime()) ? undefined : msg.date.toISOString(),
      }),
    );
    if (job.success && facts.success) out.push({ job: job.data, facts: facts.data });
  }
  return out;
}

export interface EmailAlertOptions {
  senders?: readonly string[];
  days?: number;
  onlyBrazil?: boolean;
  exec?: Exec;
  company?: string;
}

/** Conector tier 3: alertas de vaga recebidos por e-mail (Mail.app). `board` = plataforma. */
const BR_BOARDS = new Set(["catho", "infojobs", "vagascom", "gupy"]);

export async function fetchEmailAlerts(
  board: string,
  options: EmailAlertOptions = {},
): Promise<DiscoveryResult> {
  if (!PLATFORMS[board]) throw new Error(`board email-alerts inválido: ${JSON.stringify(board)}`);
  const messages = readAlertMessages(
    { days: options.days ?? 3, senders: options.senders ?? [] },
    options.exec,
  );
  const result: DiscoveryResult = { accepted: [], rejected: [] };
  const ids = new Set<string>();
  messages.forEach((msg, index) => {
    const jobs = parseAlert(board, msg);
    if (jobs.length === 0) {
      // sem corpo no registro: só o id da mensagem
      result.rejected.push({
        index,
        reason: "formato de e-mail desconhecido",
        raw: { id: msg.id },
      });
    }
    for (const j of jobs) {
      if (ids.has(j.job.externalId)) continue;
      ids.add(j.job.externalId);
      // Brazilian boards need no location check (many alerts omit it); global ones do.
      if (options.onlyBrazil && !BR_BOARDS.has(board) && !isBrazilLocation(j.facts.location))
        continue;
      result.accepted.push(j);
    }
  });
  return result;
}

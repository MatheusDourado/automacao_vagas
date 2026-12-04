import { readFileSync } from "node:fs";
import type { CareerDatabase } from "../../../packages/db/src/index.ts";
import { funnelCounts, listHeartbeats } from "../../../packages/db/src/index.ts";

export const STALE_SECONDS = 300;
const short = (sha: string) => sha.slice(0, 12);

export function maskEmail(value: string) {
  const at = value.lastIndexOf("@");
  return at < 1 ? `${value.slice(0, 1)}***` : `${value.slice(0, 1)}***${value.slice(at)}`;
}

type Criterion = { name: string; weight: number; value: number; justification: string };
function criteriaOf(assessment: unknown): Criterion[] {
  const list = (assessment as { criteria?: unknown } | null)?.criteria;
  return Array.isArray(list) ? (list as Criterion[]) : [];
}
// Biggest weighted shortfall first; only criteria that actually lost points.
const gapsOf = (criteria: Criterion[]) =>
  criteria
    .filter((c) => c.value < 1)
    .sort((a, b) => b.weight * (1 - b.value) - a.weight * (1 - a.value))
    .slice(0, 3)
    .map((c) => c.name);

type Row = Record<string, unknown>;
const all = (db: CareerDatabase, sql: string, ...args: unknown[]) =>
  db.$client.prepare(sql).all(...args) as Row[];

function artifactVersions(db: CareerDatabase, applicationId?: string) {
  const rows = all(
    db,
    `SELECT application_id AS applicationId, kind, sha256, created_at AS createdAt FROM artifacts
     ${applicationId ? "WHERE application_id = ?" : ""} ORDER BY created_at, rowid`,
    ...(applicationId ? [applicationId] : []),
  );
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const key = `${r.applicationId}:${r.kind}`;
    const version = (seen.get(key) ?? 0) + 1;
    seen.set(key, version);
    return {
      applicationId: String(r.applicationId),
      kind: String(r.kind),
      createdAt: String(r.createdAt),
      version,
      sha: short(String(r.sha256)),
    };
  });
}

export function changeToken(db: CareerDatabase) {
  return JSON.stringify([
    all(db, "SELECT count(*) n, max(rowid) m FROM events"),
    all(db, "SELECT count(*) n, max(at) m FROM heartbeats"),
    all(db, "SELECT count(*) n, max(updated_at) m, sum(score) s FROM applications"),
    all(db, "SELECT count(*) n, group_concat(status) m FROM actions"),
  ]);
}

export function summary(db: CareerDatabase, now = new Date()) {
  const versions = artifactVersions(db);
  const applications = all(
    db,
    `SELECT a.id, j.title, j.company, j.source_id AS source, a.status, a.score, a.assessment,
            a.updated_at AS updatedAt
     FROM applications a JOIN jobs j ON j.id = a.job_id
     ORDER BY a.updated_at DESC, a.id DESC LIMIT 50`,
  ).map(({ assessment, ...a }) => ({
    ...a,
    gaps: gapsOf(criteriaOf(typeof assessment === "string" ? JSON.parse(assessment) : null)),
    artifacts: versions.filter((v) => v.applicationId === a.id),
  }));
  // "hoje" = since 00:00 in São Paulo (UTC-3, no DST); shortcut: fixed offset.
  const dayStart = new Date(Math.floor((now.getTime() - 3 * 3600_000) / 86_400_000) * 86_400_000 + 3 * 3600_000);
  return {
    now: now.toISOString(),
    newToday: Number(all(db, "SELECT count(*) n FROM events WHERE from_status IS NULL AND at >= ?", dayStart.toISOString())[0]?.n ?? 0),
    funnel: funnelCounts(db),
    bySource: Object.fromEntries(
      all(
        db,
        `SELECT j.source_id s, count(*) n FROM applications a JOIN jobs j ON j.id = a.job_id GROUP BY j.source_id`,
      ).map((r) => [r.s, r.n]),
    ),
    // internal rows (bot:offset, bot:notified:*) are not components
    heartbeats: listHeartbeats(db).filter((h) => !h.component.includes(":")).map((h) => {
      const ageSeconds = Math.max(0, Math.round((now.getTime() - Date.parse(h.at)) / 1000));
      return { component: h.component, at: h.at, ageSeconds, stale: ageSeconds > STALE_SECONDS };
    }),
    queue: Object.fromEntries(
      all(db, "SELECT status s, count(*) n FROM actions GROUP BY status").map((r) => [r.s, r.n]),
    ),
    applications,
    events: all(
      db,
      `SELECT e.id, e.application_id AS applicationId, j.title, e.from_status AS "from",
              e.to_status AS "to", e.actor, e.at
       FROM events e JOIN applications a ON a.id = e.application_id JOIN jobs j ON j.id = a.job_id
       ORDER BY e.at DESC, e.rowid DESC LIMIT 50`,
    ),
    errors: all(
      db,
      `SELECT id, application_id AS applicationId, error, done_at AS at FROM actions
       WHERE status = 'failed' ORDER BY done_at DESC LIMIT 20`,
    ),
  };
}

export function detail(db: CareerDatabase, id: string) {
  const [app] = all(
    db,
    `SELECT a.id, a.status, a.score, a.assessment, a.updated_at AS updatedAt, j.title, j.company,
            j.source_id AS source, j.url, j.description, j.facts
     FROM applications a JOIN jobs j ON j.id = a.job_id WHERE a.id = ?`,
    id,
  );
  if (!app) return null;
  const { assessment, facts, ...rest } = app;
  const criteria = criteriaOf(typeof assessment === "string" ? JSON.parse(assessment) : null);
  return {
    ...rest,
    facts: parseFacts(facts),
    criteria,
    email: artifactJson(db, id, "email"),
    cv: artifactJson(db, id, "cv_json"),
    gaps: gapsOf(criteria),
    // nonce, artifact_set_hash and decided_by stay out on purpose
    approvals: all(
      db,
      `SELECT id, status, expires_at AS expiresAt, decided_at AS decidedAt, created_at AS createdAt
       FROM approvals WHERE application_id = ? ORDER BY created_at DESC`,
      id,
    ),
    actions: all(
      db,
      `SELECT id, kind, status, destination, dry_run AS dryRun, error, created_at AS createdAt,
              done_at AS doneAt FROM actions WHERE application_id = ? ORDER BY created_at DESC`,
      id,
    ).map((a) => ({ ...a, destination: maskEmail(String(a.destination)) })),
    artifacts: artifactVersions(db, id),
    events: all(
      db,
      `SELECT from_status AS "from", to_status AS "to", actor, at FROM events
       WHERE application_id = ? ORDER BY at, rowid`,
      id,
    ),
  };
}

type Facts = {
  seniority?: string; workMode?: string; location?: string;
  salaryMax?: { amount: number; currency: string; period: string }; postedAt?: string;
};
const parseFacts = (raw: unknown): Facts => {
  try {
    return typeof raw === "string" ? (JSON.parse(raw) ?? {}) : {};
  } catch {
    return {};
  }
};

/** Content (never the path) of the latest artifact of a kind; only fields meant for reading. */
function artifactJson(db: CareerDatabase, id: string, kind: "email" | "cv_json") {
  const [row] = all(
    db,
    "SELECT path FROM artifacts WHERE application_id = ? AND kind = ? ORDER BY created_at DESC, rowid DESC LIMIT 1",
    id,
    kind,
  );
  if (!row) return null;
  try {
    const j = JSON.parse(readFileSync(String(row.path), "utf8")) as Record<string, any>;
    const str = (v: unknown) => (typeof v === "string" ? v : "");
    const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
    if (kind === "email") return { subject: str(j.subject), body: str(j.body) };
    return {
      lang: str(j.lang),
      summary: str(j.summary),
      skills: list(j.skills),
      experiences: (Array.isArray(j.experiences) ? j.experiences : []).map((e: Record<string, unknown>) => ({
        title: str(e.title), company: str(e.company), bullets: list(e.bullets),
      })),
    };
  } catch {
    return null; // file missing or unreadable: the page just omits it
  }
}

const BR_TEXT =
  /brasil|brazil|são paulo|sao paulo|rio de janeiro|belo horizonte|curitiba|porto alegre|florianópolis|florianopolis|brasília|brasilia|recife|salvador|fortaleza|campinas|goiânia|goiania/i;
const BR_UF = /(^|[\s,/(-])(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO|BR)($|[\s,/)-])/;
// shortcut: text heuristic on the posting location (+ the Brazilian board ProgramaThor); upgrade with a real country field.
export const isBrazil = (location: string | undefined, source: string) =>
  source === "programathor" || (!!location && (BR_TEXT.test(location) || BR_UF.test(location)));

export type JobsQuery = {
  query: string; status: string; source: string; mode: string; br: boolean; below: boolean;
  offset: number; limit: number;
};

export function jobs(db: CareerDatabase, q: JobsQuery) {
  const hidden = q.below ? "'discovered','filtered_out'" : "'discovered','filtered_out','below_threshold'";
  const needle = q.query.toLowerCase();
  const rows = all(
    db,
    `SELECT a.id, j.title, j.company, j.source_id AS source, a.status, a.score, j.facts, a.updated_at AS updatedAt
     FROM applications a JOIN jobs j ON j.id = a.job_id
     WHERE a.score IS NOT NULL AND a.status NOT IN (${hidden})
     ORDER BY a.score DESC, a.updated_at DESC, a.id`,
  )
    .map(({ facts, ...r }) => {
      const f = parseFacts(facts);
      return { ...(r as { id: string; title: string; company: string; source: string; status: string; score: number; updatedAt: string }), location: f.location ?? null, mode: f.workMode ?? null, seniority: f.seniority ?? null, brazil: isBrazil(f.location, String(r.source)) };
    })
    .filter(
      (r) =>
        (!needle || `${r.title} ${r.company}`.toLowerCase().includes(needle)) &&
        (!q.status || r.status === q.status) &&
        (!q.source || r.source === q.source) &&
        (!q.mode || r.mode === q.mode) &&
        (!q.br || r.brazil),
    );
  return { total: rows.length, items: rows.slice(q.offset, q.offset + q.limit) };
}

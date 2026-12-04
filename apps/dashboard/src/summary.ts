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
  return {
    now: now.toISOString(),
    funnel: funnelCounts(db),
    bySource: Object.fromEntries(
      all(
        db,
        `SELECT j.source_id s, count(*) n FROM applications a JOIN jobs j ON j.id = a.job_id GROUP BY j.source_id`,
      ).map((r) => [r.s, r.n]),
    ),
    heartbeats: listHeartbeats(db).map((h) => {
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
            j.source_id AS source, j.url
     FROM applications a JOIN jobs j ON j.id = a.job_id WHERE a.id = ?`,
    id,
  );
  if (!app) return null;
  const { assessment, ...rest } = app;
  const criteria = criteriaOf(typeof assessment === "string" ? JSON.parse(assessment) : null);
  return {
    ...rest,
    criteria,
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

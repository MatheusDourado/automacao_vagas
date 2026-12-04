// Etapas compartilhadas por run_once.ts, score_pending.ts e pipeline.ts.
import { readFileSync } from "node:fs";
import { setTimeout } from "node:timers/promises";
import {
  belowThresholdApplications,
  type CareerDatabase,
  discoveredApplications,
  setAssessment,
  transition,
} from "../../packages/db/src/index.ts";
import {
  fetchAshby,
  fetchCoodesh,
  fetchEmailAlerts,
  fetchGithubIssues,
  fetchGreenhouse,
  fetchGupy,
  fetchHimalayas,
  fetchLever,
  fetchProgramathor,
  fetchRemoteOk,
  fetchTrampos,
  fetchWeworkremotely,
  fetchWorkingNomads,
} from "../../packages/discovery/src/index.ts";
import {
  type Fetcher,
  runOnce,
  selectSources,
  validateSources,
} from "../../packages/ingest/src/index.ts";
import type { MasterProfile, Preferences } from "../../packages/profile/src/index.ts";
import { assessFit, DEFAULT_SCORING_CONFIG } from "../../packages/scoring/src/index.ts";

// pausa entre fontes para não sobrecarregar os provedores
const polite =
  (f: Fetcher): Fetcher =>
  async (board, options) => {
    await setTimeout(1000);
    return f(board, options);
  };
const fetchers = {
  greenhouse: polite(fetchGreenhouse),
  lever: polite(fetchLever),
  ashby: polite(fetchAshby),
  himalayas: polite(fetchHimalayas),
  remoteok: polite(fetchRemoteOk),
  workingnomads: polite(fetchWorkingNomads),
  programathor: polite(fetchProgramathor),
  weworkremotely: polite(fetchWeworkremotely),
  "github-issues": polite(fetchGithubIssues),
  gupy: polite(fetchGupy),
  coodesh: polite(fetchCoodesh),
  trampos: polite(fetchTrampos),
  "email-alerts": fetchEmailAlerts, // substituído em ingestAll (precisa de onlyBrazil); aqui só valida o nome
};

/** `only` restringe a execução a esses conectores (ex.: smoke de fontes novas). */
const ATS = new Set(["greenhouse", "lever", "ashby"]);

/**
 * Whether a stored job still belongs to the active source selection (onlyBrazil, enabled), so
 * jobs scored before a source was disabled are not drafted. ATS boards are told apart by company.
 */
export function activeSourceFilter() {
  const raw = readFileSync(new URL("../../config/sources.json", import.meta.url), "utf8");
  const sources = validateSources(JSON.parse(raw), Object.keys(fetchers));
  const { onlyBrazil } = JSON.parse(
    readFileSync(new URL("../../config/discovery.json", import.meta.url), "utf8"),
  ) as { onlyBrazil: boolean };
  const active = selectSources(sources, { onlyBrazil });
  const connectors = new Set(active.map((s) => s.connector));
  const companies = new Set(
    active.filter((s) => ATS.has(s.connector)).map((s) => s.company.toLowerCase()),
  );
  return (job: { sourceId: string; company: string }) =>
    ATS.has(job.sourceId) ? companies.has(job.company.toLowerCase()) : connectors.has(job.sourceId);
}

export async function ingestAll(
  db: CareerDatabase,
  preferences: Preferences,
  only?: readonly string[],
) {
  const raw = readFileSync(new URL("../../config/sources.json", import.meta.url), "utf8");
  const sources = validateSources(JSON.parse(raw), Object.keys(fetchers));
  const { onlyBrazil } = JSON.parse(
    readFileSync(new URL("../../config/discovery.json", import.meta.url), "utf8"),
  ) as { onlyBrazil: boolean };
  return runOnce({
    sources: selectSources(sources, { onlyBrazil }).filter(
      (x) => !only || only.includes(x.connector),
    ),
    fetchers: {
      ...fetchers,
      // lê o Mail.app local (sem pausa de rede); sob onlyBrazil filtra cada vaga pelo local
      "email-alerts": async (board, o) => fetchEmailAlerts(board, { ...o, onlyBrazil }),
    },
    db,
    preferences,
    now: new Date(),
  });
}

/** Cutoff lowered: `below_threshold` with stored score >= cutoff and no blocking reason go back to `scored` (idempotent). */
export function promoteBelowThreshold(db: CareerDatabase, cutoff: number) {
  let n = 0;
  for (const a of belowThresholdApplications(db)) {
    const blocking = (a.assessment as { blocking?: unknown[] } | null)?.blocking;
    if (a.score === null || a.score < cutoff || (blocking?.length ?? 0) > 0) continue;
    const t = transition(db, {
      applicationId: a.id,
      expectedVersion: a.version,
      to: "scored",
      actor: "score",
      at: new Date().toISOString(),
      detail: `corte ${cutoff}`,
    });
    if (t.ok) n++;
  }
  return n;
}

/** Pontua candidaturas em `discovered`; devolve as avaliadas e contagens. */
export function scorePending(db: CareerDatabase, profile: MasterProfile, preferences: Preferences) {
  const promoted = promoteBelowThreshold(db, DEFAULT_SCORING_CONFIG.cutoff);
  const pending = discoveredApplications(db);
  const scored: { title: string; company: string; score: number; passes: boolean }[] = [];
  const stats = { scored: 0, below_threshold: 0, conflicts: 0 };
  for (const { app, job } of pending) {
    const fit = assessFit(job.facts ?? {}, profile, preferences, job);
    const at = new Date().toISOString();
    setAssessment(db, app.id, fit.score, fit);
    let result = transition(db, {
      applicationId: app.id,
      expectedVersion: app.version,
      to: "scored",
      actor: "score",
      at,
    });
    if (result.ok && !fit.passes)
      result = transition(db, {
        applicationId: app.id,
        expectedVersion: result.version,
        to: "below_threshold",
        actor: "score",
        at,
      });
    if (!result.ok) {
      stats.conflicts++;
      continue;
    }
    stats[fit.passes ? "scored" : "below_threshold"]++;
    scored.push({ title: job.title, company: job.company, score: fit.score, passes: fit.passes });
  }
  return { pending: pending.length, stats, scored, promoted };
}

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { applications, openDatabase } from "@careerops/db";
import { expect, it } from "vitest";
import { fetchAshby, fetchGreenhouse, fetchLever } from "../../discovery/src/index.ts";
import { loadPreferences } from "../../profile/src/index.ts";
import {
  type Fetcher,
  runOnce,
  type Source,
  selectSources,
  validateSources,
} from "../src/index.ts";

const fixture = (name: string) =>
  readFileSync(new URL(`../../discovery/tests/fixtures/${name}.json`, import.meta.url), "utf8");
const fakeFetch = (name: string) =>
  (async () => new Response(fixture(name), { status: 200 })) as typeof fetch;

const source = (connector: string, board: string): Source => ({
  connector,
  board,
  company: "Example",
  why: "teste",
  termsCheckedAt: "2026-12-03",
  companyCountry: "BR",
  enabled: true,
});
const fetchers: Record<string, Fetcher> = {
  greenhouse: (b, o) => fetchGreenhouse(b, { ...o, fetch: fakeFetch("greenhouse") }),
  lever: (b, o) => fetchLever(b, { ...o, fetch: fakeFetch("lever") }),
  ashby: (b, o) => fetchAshby(b, { ...o, fetch: fakeFetch("ashby") }),
};
const sources = [source("greenhouse", "a"), source("lever", "b"), source("ashby", "c")];
const preferences = loadPreferences(
  fileURLToPath(new URL("../../../config/preferences.example.json", import.meta.url)),
);
const now = new Date("2026-12-03T12:00:00.000Z");

function withDb(fn: (db: ReturnType<typeof openDatabase>) => Promise<void>) {
  return async () => {
    const dir = mkdtempSync(join(tmpdir(), "careerops-run-"));
    const db = openDatabase(join(dir, "state.sqlite"));
    try {
      await fn(db);
    } finally {
      db.$client.close();
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

it(
  "persiste o que os conectores trazem e a segunda execução só conta duplicatas",
  withDb(async (db) => {
    const first = await runOnce({ sources, fetchers, db, preferences, now });
    const fetched = first.totals.fetched;
    expect(fetched).toBeGreaterThan(0);
    expect(first.totals).toMatchObject({ inserted: fetched, duplicates: 0, errors: 0 });
    expect(db.select().from(applications).all()).toHaveLength(fetched);

    const second = await runOnce({ sources, fetchers, db, preferences, now });
    expect(second.totals).toMatchObject({ inserted: 0, duplicates: fetched, errors: 0 });
    expect(db.select().from(applications).all()).toHaveLength(fetched);
  }),
);

it(
  "uma fonte que falha é registrada e não interrompe as demais",
  withDb(async (db) => {
    const boom: Fetcher = async () => {
      throw new Error("HTTP 500");
    };
    const r = await runOnce({
      sources,
      fetchers: { ...fetchers, lever: boom },
      db,
      preferences,
      now,
    });
    expect(r.sources.map((s) => s.error)).toEqual([undefined, "HTTP 500", undefined]);
    expect(r.totals.errors).toBe(1);
    expect(r.sources[2]?.inserted).toBeGreaterThan(0);
  }),
);

it(
  "conta vagas aceitas sem fatos extraídos",
  withDb(async (db) => {
    const noFacts: Fetcher = async (b, o) => {
      const r = await fetchGreenhouse(b, { ...o, fetch: fakeFetch("greenhouse") });
      return { ...r, accepted: r.accepted.map((x, i) => (i === 0 ? { ...x, facts: {} } : x)) };
    };
    const r = await runOnce({
      sources: [sources[0] as Source],
      fetchers: { greenhouse: noFacts },
      db,
      preferences,
      now,
    });
    expect(r.sources[0]?.withoutFacts).toBe(1);
  }),
);

it("validateSources rejeita conector desconhecido e duplicatas", () => {
  expect(() => validateSources([source("x", "a")], ["greenhouse"])).toThrow("connector inválido");
  expect(() =>
    validateSources([source("greenhouse", "a"), source("greenhouse", "A")], ["greenhouse"]),
  ).toThrow("duplicada");
});

it("validateSources exige companyCountry (ISO ou mixed) e enabled booleano", () => {
  const ok = source("greenhouse", "a");
  expect(() => validateSources([{ ...ok, companyCountry: "brazil" }], ["greenhouse"])).toThrow(
    "companyCountry",
  );
  expect(() => validateSources([{ ...ok, enabled: "yes" }], ["greenhouse"])).toThrow("enabled");
  expect(validateSources([{ ...ok, companyCountry: "mixed" }], ["greenhouse"])).toHaveLength(1);
});

it("selectSources ignora desabilitadas e, com onlyBrazil, só aceita companyCountry BR", () => {
  const all = [
    source("greenhouse", "br"),
    { ...source("greenhouse", "off"), enabled: false },
    { ...source("greenhouse", "us"), companyCountry: "US" },
    { ...source("greenhouse", "agg"), companyCountry: "mixed" },
  ];
  expect(selectSources(all, { onlyBrazil: false }).map((s) => s.board)).toEqual([
    "br",
    "us",
    "agg",
  ]);
  expect(selectSources(all, { onlyBrazil: true }).map((s) => s.board)).toEqual(["br"]);
});

it("validateSources aceita termo com espaços só para gupy", () => {
  const ok = { ...source("gupy", "react native") };
  expect(validateSources([ok], ["gupy"])).toHaveLength(1);
  expect(() => validateSources([{ ...ok, connector: "greenhouse" }], ["greenhouse"])).toThrow(
    "board",
  );
});

it("email-alerts exige senders e passa na seleção onlyBrazil mesmo como mixed", () => {
  const s = { ...source("email-alerts", "linkedin"), companyCountry: "mixed" };
  expect(() => validateSources([s], ["email-alerts"])).toThrow("senders");
  const ok = validateSources([{ ...s, senders: ["a@b.com"] }], ["email-alerts"]);
  expect(selectSources(ok, { onlyBrazil: true })).toHaveLength(1);
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fetchHimalayas, fetchRemoteOk, fetchWorkingNomads } from "../src/index.ts";

const load = (name: string) =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));

function fakeFetch(...bodies: unknown[]) {
  const calls: Array<{ url: string; headers: unknown }> = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), headers: init?.headers });
    return new Response(JSON.stringify(bodies[Math.min(calls.length - 1, bodies.length - 1)]));
  }) as typeof fetch;
  return { impl, calls };
}

describe("Himalayas", () => {
  it("mapeia fixture real: remoto, nível, salário anual e restrição de região", async () => {
    const { impl, calls } = fakeFetch(load("himalayas"));
    const r = await fetchHimalayas("all", { fetch: impl });
    expect(calls).toHaveLength(1); // sem nextCursor: uma página só
    expect(calls[0]?.url).toBe("https://himalayas.app/jobs/api?limit=20");
    expect(calls[0]?.headers).toMatchObject({
      "user-agent": expect.stringContaining("careerops-bot"),
    });
    expect(r.rejected).toEqual([]);
    const [sales, java, hourly] = r.accepted;
    expect(sales?.job).toMatchObject({
      sourceId: "himalayas",
      company: "National Debt Relief, LLC.",
      externalId: expect.stringContaining("inside-sales-representative"),
      url: expect.stringContaining("?utm_source=api"), // applicationLink, não o guid
    });
    expect(sales?.facts).toEqual({
      seniority: "pleno",
      workMode: "remote",
      salaryMax: { amount: 31200, currency: "USD", period: "year" },
      postedAt: new Date(1796324719 * 1000).toISOString(),
    });
    expect(java?.facts).toMatchObject({ seniority: "senior", location: "Romania" });
    expect(java?.facts.salaryMax).toBeUndefined();
    // Entry-level sem equivalente e salário por hora: nenhum dos dois vira fato
    expect(hourly?.facts.seniority).toBeUndefined();
    expect(hourly?.facts.salaryMax).toBeUndefined();
    expect(hourly?.facts.location).toBe("United States");
  });

  it("segue o cursor por no máximo 3 páginas", async () => {
    const job = load("himalayas").jobs[0];
    const page = { jobs: [job], nextCursor: "abc=" };
    const { impl, calls } = fakeFetch(page);
    const r = await fetchHimalayas("all", { fetch: impl });
    expect(calls.map((c) => c.url)).toEqual([
      "https://himalayas.app/jobs/api?limit=20",
      "https://himalayas.app/jobs/api?limit=20&cursor=abc%3D",
      "https://himalayas.app/jobs/api?limit=20&cursor=abc%3D",
    ]);
    expect(r.accepted).toHaveLength(3);
  });

  it("item inválido vai para rejected e board inválido lança", async () => {
    const jobs = load("himalayas").jobs;
    const { impl } = fakeFetch({
      jobs: [{ ...jobs[0], applicationLink: "nope" }, "lixo", jobs[1]],
    });
    const r = await fetchHimalayas("all", { fetch: impl });
    expect(r.accepted).toHaveLength(1);
    expect(r.rejected.map((x) => x.index)).toEqual([0, 1]);
    expect(r.rejected[0]?.reason).toContain("url");
    await expect(fetchHimalayas("../x", { fetch: impl })).rejects.toThrow("board inválido");
  });

  it("resposta sem lista falha", async () => {
    const { impl } = fakeFetch({ nada: true });
    await expect(fetchHimalayas("all", { fetch: impl })).rejects.toThrow("lista esperada");
  });
});

describe("Remote OK", () => {
  it("ignora o aviso legal e mapeia a fixture real", async () => {
    const { impl, calls } = fakeFetch(load("remoteok"));
    const r = await fetchRemoteOk("all", { fetch: impl });
    expect(calls.map((c) => c.url)).toEqual(["https://remoteok.com/api"]);
    expect(r.rejected).toEqual([]);
    expect(r.accepted).toHaveLength(3);
    const [first] = r.accepted;
    expect(first?.job).toMatchObject({
      sourceId: "remoteok",
      externalId: "1138442",
      company: "Ontrac Solutions",
      url: expect.stringContaining("remoteOK.com/remote-jobs/"), // link de volta ao original
    });
    expect(first?.job.description).toContain("Tags: ");
    // salary_min/max sem período explícito: não vira fato
    expect(first?.facts).toEqual({
      seniority: "senior",
      workMode: "remote",
      location: "US Only",
      postedAt: "2026-12-02T05:00:59.000Z",
    });
  });

  it("item inválido vai para rejected e board inválido lança", async () => {
    const [legal, a] = load("remoteok");
    const { impl } = fakeFetch([legal, { ...a, url: "x" }, 7]);
    const r = await fetchRemoteOk("all", { fetch: impl });
    expect(r.accepted).toEqual([]);
    expect(r.rejected.map((x) => x.index)).toEqual([0, 1]);
    await expect(fetchRemoteOk("remote-dev", { fetch: impl })).rejects.toThrow("board inválido");
  });
});

describe("Working Nomads", () => {
  it("mapeia fixture real; categoria e tags entram na descrição", async () => {
    const { impl, calls } = fakeFetch(load("workingnomads"));
    const r = await fetchWorkingNomads("all", { fetch: impl });
    expect(calls.map((c) => c.url)).toEqual(["https://www.workingnomads.com/api/exposed_jobs/"]);
    expect(r.rejected).toEqual([]);
    const [dev] = r.accepted;
    expect(dev?.job).toMatchObject({
      sourceId: "workingnomads",
      externalId: "https://www.workingnomads.com/job/go/2068767/",
      company: "Lemon.io",
    });
    expect(dev?.job.description).toContain("Tags: Development, software engineering,blockchain");
    expect(dev?.facts).toEqual({
      seniority: "senior",
      workMode: "remote",
      location: "Europe, LATAM, APAC, the U.S., Canada",
      postedAt: "2026-12-03T12:15:02.000Z",
    });
  });

  it("item inválido vai para rejected e board inválido lança", async () => {
    const [a] = load("workingnomads");
    const { impl } = fakeFetch([{ ...a, title: "" }]);
    const r = await fetchWorkingNomads("all", { fetch: impl });
    expect(r.rejected[0]?.reason).toContain("title");
    await expect(fetchWorkingNomads("dev", { fetch: impl })).rejects.toThrow("board inválido");
  });
});

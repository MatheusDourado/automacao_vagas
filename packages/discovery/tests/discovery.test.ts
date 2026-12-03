import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fetchAshby, fetchGreenhouse, fetchLever } from "../src/index.ts";

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8");

function fakeFetch(body: string, status = 200) {
  const calls: string[] = [];
  const impl = (async (input: string | URL | Request) => {
    calls.push(String(input));
    return new Response(body, { status });
  }) as typeof fetch;
  return { impl, calls };
}

describe("Greenhouse", () => {
  it("mapeia vagas válidas e reporta inválidas", async () => {
    const { impl, calls } = fakeFetch(fixture("greenhouse"));
    const r = await fetchGreenhouse("acme", { fetch: impl });
    expect(calls).toEqual(["https://boards-api.greenhouse.io/v1/boards/acme/jobs?content=true"]);
    expect(r.accepted).toEqual([
      {
        job: {
          sourceId: "greenhouse",
          externalId: "4001",
          company: "acme",
          title: "Backend Engineer",
          url: "https://boards.greenhouse.io/acme/jobs/4001",
          description: "&lt;p&gt;Build APIs&lt;/p&gt;",
        },
        facts: {
          location: "Remote - Brazil",
          workMode: "remote", // inferido do local
          postedAt: "2026-11-01T14:00:00.000Z",
        },
      },
    ]);
    expect(r.rejected.map((x) => x.index)).toEqual([1, 2]);
    expect(r.rejected[0]?.reason).toContain("title");
    expect(r.rejected[1]?.reason).toContain("url");
  });
});

describe("Greenhouse campos reais", () => {
  const one = (extra: object) =>
    JSON.stringify({
      jobs: [{ id: 1, title: "T", absolute_url: "https://x.io/1", content: "c", ...extra }],
    });

  it("postedAt vem de first_published, não de updated_at; sem ele é omitido", async () => {
    const old = new Date(Date.now() - 40 * 86_400_000).toISOString();
    const body = one({ first_published: old, updated_at: new Date().toISOString() });
    const r = await fetchGreenhouse("acme", { fetch: fakeFetch(body).impl });
    expect(r.accepted[0]?.facts.postedAt).toBe(old);
    const none = await fetchGreenhouse("acme", {
      fetch: fakeFetch(one({ updated_at: new Date().toISOString() })).impl,
    });
    expect(none.accepted[0]?.facts.postedAt).toBeUndefined();
  });

  it("company: company_name da API, sobrescrito pela opção", async () => {
    const body = one({ company_name: "C6 Bank SA" });
    const api = await fetchGreenhouse("c6", { fetch: fakeFetch(body).impl });
    expect(api.accepted[0]?.job.company).toBe("C6 Bank SA");
    const opt = await fetchGreenhouse("c6", { fetch: fakeFetch(body).impl, company: "C6 Bank" });
    expect(opt.accepted[0]?.job.company).toBe("C6 Bank");
    const blank = await fetchGreenhouse("c6", { fetch: fakeFetch(body).impl, company: "  " });
    expect(blank.accepted[0]?.job.company).toBe("C6 Bank SA");
  });
});

describe("Lever", () => {
  it("mapeia workMode, local, salário, data e listas sem inventar campos", async () => {
    const { impl, calls } = fakeFetch(fixture("lever"));
    const r = await fetchLever("acme", { fetch: impl });
    expect(calls).toEqual(["https://api.lever.co/v0/postings/acme?mode=json"]);
    expect(r.accepted).toHaveLength(2);
    expect(r.accepted[0]?.facts).toEqual({
      location: "Sao Paulo",
      workMode: "hybrid",
      salaryMax: { amount: 2000, currency: "BRL", period: "month" },
      postedAt: "2025-12-03T00:00:00.000Z",
    });
    expect(r.accepted[0]?.job.description).toBe(
      "Run the platform\n\nRequirements\n\n<li>Go</li>\n\nBenefits here",
    );
    // intervalo desconhecido: salário omitido
    expect(r.accepted[1]?.facts).toEqual({});
    expect(r.accepted[1]?.job.company).toBe("acme");
    expect(r.rejected.map((x) => x.index)).toEqual([2, 3]);
    expect(r.rejected[0]?.reason).toContain("title");
    expect(r.rejected[1]?.reason).toBe("item não é um objeto");
  });

  it("company da opção e locais extras de allLocations", async () => {
    const body = JSON.stringify([
      {
        id: "l-1",
        text: "T",
        hostedUrl: "https://jobs.lever.co/acme/l-1",
        description: "d",
        workplaceType: "hybrid",
        categories: { location: "X", allLocations: ["X", "Y"] },
      },
    ]);
    const r = await fetchLever("acme", { fetch: fakeFetch(body).impl, company: "Acme Inc" });
    expect(r.accepted[0]?.job.company).toBe("Acme Inc");
    expect(r.accepted[0]?.facts.location).toBe("X | Y");
    const blank = await fetchLever("acme", { fetch: fakeFetch(body).impl, company: "  " });
    expect(blank.accepted[0]?.job.company).toBe("acme");
  });

  it("fato inválido é omitido e não derruba a vaga", async () => {
    const body = JSON.stringify([
      {
        id: "x-1",
        text: "T",
        hostedUrl: "https://jobs.lever.co/acme/x-1",
        description: "d",
        additional: "extra",
        createdAt: 8.64e15,
        salaryRange: { currency: "BRL", interval: "per-year-salary", max: -5 },
      },
    ]);
    const r = await fetchLever("acme", { fetch: fakeFetch(body).impl });
    expect(r.rejected).toEqual([]);
    expect(r.accepted[0]?.facts).toEqual({});
    expect(r.accepted[0]?.job.description).toBe("d\n\nextra");
  });
});

describe("Ashby", () => {
  it("usa id e mapeia local, modo e data", async () => {
    const { impl, calls } = fakeFetch(fixture("ashby"));
    const r = await fetchAshby("acme", { fetch: impl });
    expect(calls).toEqual([
      "https://api.ashbyhq.com/posting-api/job-board/acme?includeCompensation=true",
    ]);
    expect(r.accepted.map((a) => a.job.externalId)).toEqual(["uuid-b-1", "uuid-b-2", "uuid-b-3"]);
    expect(r.accepted[0]?.facts).toEqual({
      location: "Berlin",
      seniority: "staff", // inferido do título
      workMode: "remote",
      postedAt: "2026-11-02T12:30:00.000Z",
    });
    expect(r.accepted[0]?.job.description).toBe("Lead things");
    expect(r.accepted[1]?.facts.workMode).toBe("onsite");
    // sem workplaceType, isRemote não define o modo
    expect(r.accepted[2]?.facts).toEqual({ location: "Madrid" });
    expect(r.rejected.map((x) => x.index)).toEqual([3]);
    expect(r.rejected[0]?.reason).toContain("description");
  });

  const ashbyJob = (extra: object) =>
    JSON.stringify({
      jobs: [
        {
          title: "T",
          jobUrl: "https://jobs.ashbyhq.com/acme/z-1",
          descriptionPlain: "d",
          ...extra,
        },
      ],
    });
  const salary = (interval: string, maxValue = 300000) => ({
    compensationType: "Salary",
    interval,
    currencyCode: "BRL",
    minValue: 100000,
    maxValue,
  });

  it("company da opção, locais secundários e salário", async () => {
    const body = ashbyJob({
      id: "u-1",
      location: "X",
      secondaryLocations: [{ location: "Y" }, { location: "X" }],
      compensation: { summaryComponents: [salary("1 YEAR"), { compensationType: "Bonus" }] },
    });
    const r = await fetchAshby("acme", { fetch: fakeFetch(body).impl, company: "Acme Inc" });
    expect(r.accepted[0]?.job.company).toBe("Acme Inc");
    expect(r.accepted[0]?.job.externalId).toBe("u-1");
    expect(r.accepted[0]?.facts.location).toBe("X | Y");
    expect(r.accepted[0]?.facts.salaryMax).toEqual({
      amount: 300000,
      currency: "BRL",
      period: "year",
    });
  });

  it("salário via compensationTiers mensal; ambíguo ou intervalo desconhecido é omitido", async () => {
    const run = async (compensation: object) =>
      (await fetchAshby("acme", { fetch: fakeFetch(ashbyJob({ compensation })).impl })).accepted[0]
        ?.facts.salaryMax;
    expect(await run({ compensationTiers: [{ components: [salary("1 MONTH", 9000)] }] })).toEqual({
      amount: 9000,
      currency: "BRL",
      period: "month",
    });
    expect(
      await run({ summaryComponents: [salary("1 YEAR"), salary("1 YEAR", 5)] }),
    ).toBeUndefined();
    expect(await run({ summaryComponents: [salary("1 HOUR")] })).toBeUndefined();
    // summary vazio cai nos tiers
    expect(
      await run({ summaryComponents: [], compensationTiers: [{ components: [salary("1 YEAR")] }] }),
    ).toEqual({ amount: 300000, currency: "BRL", period: "year" });
    // tiers achatados com vários Salary: ambíguo
    expect(
      await run({
        compensationTiers: [
          { components: [salary("1 YEAR")] },
          { components: [salary("1 YEAR", 400000)] },
        ],
      }),
    ).toBeUndefined();
  });

  it("descrição vazia cai no fallback HTML", async () => {
    const body = JSON.stringify({
      jobs: [
        {
          title: "T",
          jobUrl: "https://jobs.ashbyhq.com/acme/z-1",
          descriptionPlain: "",
          descriptionHtml: "<p>h</p>",
        },
      ],
    });
    const r = await fetchAshby("acme", { fetch: fakeFetch(body).impl });
    expect(r.accepted[0]?.job.description).toBe("<p>h</p>");
    expect(r.accepted[0]?.job.externalId).toBe("z-1");
    const blank = await fetchAshby("acme", { fetch: fakeFetch(body).impl, company: " " });
    expect(blank.accepted[0]?.job.company).toBe("acme");
  });
});

describe("falhas de transporte", () => {
  it("HTTP não-2xx lança erro", async () => {
    const { impl } = fakeFetch("{}", 503);
    await expect(fetchLever("acme", { fetch: impl })).rejects.toThrow("HTTP 503");
  });

  it("timeout aborta a requisição", async () => {
    const hang = ((_: unknown, init?: RequestInit) =>
      new Promise((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      })) as typeof fetch;
    await expect(fetchGreenhouse("acme", { fetch: hang, timeoutMs: 20 })).rejects.toThrow();
  });

  it("corpo sem a lista esperada lança erro", async () => {
    const { impl } = fakeFetch('{"foo":1}');
    await expect(fetchAshby("acme", { fetch: impl })).rejects.toThrow("lista esperada");
  });
});

describe("validação do id", () => {
  it.each([fetchGreenhouse, fetchLever, fetchAshby])("rejeita id fora do padrão", async (fn) => {
    const { impl, calls } = fakeFetch("[]");
    for (const bad of ["", "a/b", "a?x=1", "../x", "a b"]) {
      await expect(fn(bad, { fetch: impl })).rejects.toThrow("inválido");
    }
    expect(calls).toEqual([]);
  });
});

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
        facts: { location: "Remote - Brazil", postedAt: "2026-11-01T14:00:00.000Z" },
      },
    ]);
    expect(r.rejected.map((x) => x.index)).toEqual([1, 2]);
    expect(r.rejected[0]?.reason).toContain("title");
    expect(r.rejected[1]?.reason).toContain("url");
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
  it("deriva externalId da jobUrl e mapeia local, modo e data", async () => {
    const { impl, calls } = fakeFetch(fixture("ashby"));
    const r = await fetchAshby("acme", { fetch: impl });
    expect(calls).toEqual([
      "https://api.ashbyhq.com/posting-api/job-board/acme?includeCompensation=true",
    ]);
    expect(r.accepted.map((a) => a.job.externalId)).toEqual(["b-1", "b-2", "b-3"]);
    expect(r.accepted[0]?.facts).toEqual({
      location: "Berlin",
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

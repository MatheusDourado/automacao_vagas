import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fetchGithubIssues } from "../src/index.ts";

const fixture = readFileSync(new URL("./fixtures/github-issues.json", import.meta.url), "utf8");

function fakeFetch(body: string | string[], status = 200) {
  const calls: { url: string; headers: HeadersInit | undefined }[] = [];
  const bodies = Array.isArray(body) ? [...body] : [body];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), headers: init?.headers });
    return new Response(bodies.shift() ?? "[]", { status });
  }) as typeof fetch;
  return { impl, calls };
}

describe("GitHub Issues", () => {
  it("mapeia rótulos em fatos, ignora PR e aviso e usa fallback de empresa", async () => {
    const { impl, calls } = fakeFetch(fixture);
    const r = await fetchGithubIssues("frontendbr/vagas", { fetch: impl, company: "Board X" });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(
      "https://api.github.com/repos/frontendbr/vagas/issues?state=open&per_page=100&page=1",
    );
    expect(JSON.stringify(calls[0]?.headers)).toContain("careerops-bot");
    expect(r.rejected).toEqual([]);
    expect(r.accepted.map((a) => a.job.externalId)).toEqual([
      "https://github.com/frontendbr/vagas/issues/8577",
      "https://github.com/frontendbr/vagas/issues/8578",
      "https://github.com/backend-br/vagas/issues/12503",
      "https://github.com/react-brasil/vagas/issues/3039",
    ]);
    const [angular, hause, eloverde, coodesh] = r.accepted;
    expect(angular?.job).toMatchObject({
      sourceId: "github-issues",
      company: "DataBite",
      title: "[Remoto] Angular Front-End Developer Pleno na DataBite",
      url: "https://github.com/frontendbr/vagas/issues/8577",
    });
    expect(angular?.job.description).toContain("## Nossa empresa");
    expect(angular?.facts).toEqual({
      seniority: "pleno",
      workMode: "remote",
      contractType: "pj",
      postedAt: "2026-11-28T22:20:02.000Z",
    });
    // local vem da tag inicial; sem rótulo de modalidade, o resto fica por conta de inferFacts
    expect(hause?.job.company).toBe("Hause Tech");
    expect(hause?.facts).toMatchObject({
      seniority: "senior",
      location: "Valinhos/SP",
      contractType: "pj",
    });
    // título "- Eloverde" é ambíguo: empresa cai no fallback
    expect(eloverde?.job.company).toBe("Eloverde");
    expect(eloverde?.facts).toMatchObject({ seniority: "pleno", workMode: "remote" });
    // rótulos Pleno + Senior em conflito: fica sem senioridade, sem inferir do título; emoji ignorado
    expect(coodesh?.facts).toEqual({
      workMode: "remote",
      contractType: "pj",
      postedAt: "2026-10-30T18:32:24.000Z",
    });
  });

  it("item inválido vai para rejected e issue sem corpo usa o título", async () => {
    const { impl } = fakeFetch(
      JSON.stringify([
        { number: 1, html_url: "https://github.com/a/b/issues/1", labels: [] },
        {
          number: 2,
          title: "Dev Go na Acme",
          html_url: "https://github.com/a/b/issues/2",
          body: null,
        },
        "texto",
        {
          title: "[PT-BR] - Regras para divulgação de vagas.",
          html_url: "https://github.com/a/b/issues/3",
        },
      ]),
    );
    const r = await fetchGithubIssues("a/b", { fetch: impl });
    expect(r.rejected.map((x) => x.index)).toEqual([0, 2]);
    expect(r.rejected[0]?.reason).toContain("title");
    expect(r.accepted).toHaveLength(1);
    expect(r.accepted[0]?.job).toMatchObject({ company: "Acme", description: "Dev Go na Acme" });
  });

  it("pagina até 2 páginas quando a primeira vem cheia", async () => {
    const issue = (n: number) => ({
      title: `Vaga ${n}`,
      html_url: `https://github.com/a/b/issues/${n}`,
      body: "x",
      labels: [],
    });
    const full = JSON.stringify(Array.from({ length: 100 }, (_, i) => issue(i)));
    const { impl, calls } = fakeFetch([full, full, full]);
    const r = await fetchGithubIssues("a/b", { fetch: impl });
    expect(calls.map((c) => c.url.slice(-6))).toEqual(["page=1", "page=2"]);
    expect(r.accepted).toHaveLength(200);
  });

  it("board inválido lança erro sem chamar a rede", async () => {
    const { impl, calls } = fakeFetch("[]");
    for (const bad of ["", "a", "a/b/c", "../x", "a/..", "a b/c", "a/b?x=1", "https://x/y"]) {
      await expect(fetchGithubIssues(bad, { fetch: impl })).rejects.toThrow("inválido");
    }
    expect(calls).toEqual([]);
  });

  it("HTTP 403 (limite anônimo) lança erro", async () => {
    const { impl } = fakeFetch("{}", 403);
    await expect(fetchGithubIssues("a/b", { fetch: impl })).rejects.toThrow("HTTP 403");
  });
});

const one = (title: string, labels: string[], body = "corpo") =>
  JSON.stringify([
    {
      title,
      html_url: "https://github.com/a/b/issues/9",
      body,
      labels: labels.map((name) => ({ name })),
    },
  ]);
const run = async (title: string, labels: string[] = []) => {
  const r = await fetchGithubIssues("a/b", {
    fetch: fakeFetch(one(title, labels)).impl,
    company: "Fallback",
  });
  expect(r.rejected).toEqual([]);
  return r.accepted[0];
};

describe("GitHub Issues: empresa do título", () => {
  it.each([
    ["Dev Pleno na Área de Pagamentos @ Acme", "Acme"],
    ["Dev na Plataforma X na Acme", "Acme"],
    ["Dev na Área de Pagamentos", "Fallback"],
    ["Dev Back-end - Acme", "Acme"],
    ["[Remote] Founding Backend Engineer (AI) Senior - Alygn", "Alygn"],
    ["Dev Back-end - Remoto", "Fallback"],
    ["Dev Front-end - São Paulo", "Fallback"],
    ["Dev na empresa de dados", "Fallback"],
    ["Dev na Um Dois Três Quatro Cinco", "Fallback"],
  ])("%s", async (title, company) => {
    expect((await run(title))?.job.company).toBe(company);
  });
});

describe("GitHub Issues: conflito de labels", () => {
  it.each([
    [["Pleno", "Sênior"], "Dev Pleno", "seniority"],
    [["Remoto", "Híbrido"], "[Remoto] Dev", "workMode"],
    [["CLT", "PJ"], "Dev CLT", "contractType"],
  ])("%j deixa o fato sem valor", async (labels, title, field) => {
    expect((await run(title, labels))?.facts).not.toHaveProperty(field);
  });

  it("sem label o inferFacts preenche; com label único ele vale", async () => {
    expect((await run("[Remoto] Dev Sênior"))?.facts).toMatchObject({
      seniority: "senior",
      workMode: "remote",
    });
    expect((await run("[Remoto] Dev Sênior", ["Pleno", "Presencial"]))?.facts).toMatchObject({
      seniority: "pleno",
      workMode: "onsite",
    });
  });

  it("Júnior e Estágio viram junior; Especialista é ignorado", async () => {
    expect((await run("Dev", ["Júnior"]))?.facts.seniority).toBe("junior");
    expect((await run("Dev", ["👦 Estágio"]))?.facts.seniority).toBe("junior");
    expect((await run("Dev Sênior", ["Especialista"]))?.facts.seniority).toBe("senior");
    expect((await run("Dev", ["Júnior", "Pleno"]))?.facts).not.toHaveProperty("seniority");
  });
});

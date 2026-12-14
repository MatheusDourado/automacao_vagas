import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fetchCoodesh, fetchGupy, fetchTrampos } from "../src/index.ts";

const fx = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

/** Fetch falso por URL exata ou prefixo; registra as chamadas. */
function router(routes: Record<string, string>, status = 200) {
  const calls: { url: string; headers: HeadersInit | undefined }[] = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, headers: init?.headers });
    const key = Object.keys(routes).find((k) => url === k || url.startsWith(`${k}/`));
    return new Response(key === undefined ? "nope" : routes[key], {
      status: key === undefined ? 404 : status,
    });
  }) as typeof fetch;
  return { impl, calls };
}

describe("Gupy", () => {
  const url = "https://portal.gupy.io/job-search/term=react%20native";
  it("lê __NEXT_DATA__ e mapeia campos", async () => {
    const { impl, calls } = router({ [url]: fx("gupy.html") });
    const r = await fetchGupy("react native", { fetch: impl, company: "Gupy" });
    expect(calls).toHaveLength(1);
    expect(JSON.stringify(calls[0]?.headers)).toContain("careerops-personal/0.1");
    expect(r.rejected).toEqual([]);
    expect(r.accepted).toHaveLength(4);
    const [first, second] = r.accepted;
    expect(first?.job).toMatchObject({
      sourceId: "gupy",
      externalId: "12967256",
      company: "Stefanini Group",
      title: "Desenvolvedor Front-end React Native Sr",
      url: expect.stringContaining("https://stefanini.gupy.io/job/"),
    });
    expect(first?.job.description).not.toMatch(/&nbsp;|<[a-z]/);
    expect(first?.facts).toMatchObject({
      workMode: "remote",
      postedAt: "2026-12-02T11:44:40.436Z",
    });
    expect(second?.facts).toMatchObject({ workMode: "hybrid", location: "Bogotá" });
  });

  it("falha com erro claro se __NEXT_DATA__ sumiu ou o formato mudou", async () => {
    const none = router({ [url]: "<html></html>" });
    await expect(fetchGupy("react native", { fetch: none.impl })).rejects.toThrow(
      /__NEXT_DATA__ ausente/,
    );
    const shape = router({
      [url]: '<script id="__NEXT_DATA__" type="application/json">{"props":{}}</script>',
    });
    await expect(fetchGupy("react native", { fetch: shape.impl })).rejects.toThrow(
      /lista de vagas ausente/,
    );
    await expect(fetchGupy("a/../b", { fetch: none.impl })).rejects.toThrow(/inválido/);
  });
});

describe("Coodesh", () => {
  const sitemap = fx("coodesh-sitemap.xml");
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1] as string);
  const now = new Date("2026-12-04T12:00:00Z");

  it("busca só vagas recentes (lastmod 30 dias), mapeia JSON-LD e usa remoto", async () => {
    const routes: Record<string, string> = { "https://coodesh.com/sitemaps/jobs.xml": sitemap };
    for (const u of urls) routes[u] = fx("coodesh-job.html");
    const { impl, calls } = router(routes);
    const r = await fetchCoodesh("all", { fetch: impl, delayMs: 0, now });
    // 3 URLs no sitemap, 1 com lastmod de 2026-10-31 (> 30 dias) fora: sitemap + 2 páginas
    expect(calls.map((c) => c.url)).toEqual([
      "https://coodesh.com/sitemaps/jobs.xml",
      urls[0],
      urls[1],
    ]);
    expect(JSON.stringify(calls[1]?.headers)).toContain("careerops-personal/0.1");
    expect(r.rejected).toEqual([]);
    expect(r.accepted[0]?.job).toMatchObject({
      sourceId: "coodesh",
      company: "Gove",
      title: "Engenheiro(a) de Segurança da Informação",
      externalId: urls[0],
      url: urls[0],
    });
    expect(r.accepted[0]?.job.description).not.toMatch(/<\/?(p|strong)>/);
    expect(r.accepted[0]?.facts).toMatchObject({
      workMode: "remote",
      location: "Brasil",
      postedAt: "2026-03-31T00:00:00.000Z",
    });
  });

  it("ignora vaga expirada, reporta página sem JSON-LD e erro de sitemap", async () => {
    const expired = fx("coodesh-job.html").replace(
      "2026-12-31T23:59:59-03:00",
      "2026-11-01T00:00:00-03:00",
    );
    const { impl } = router({
      "https://coodesh.com/sitemaps/jobs.xml": sitemap,
      [urls[0] as string]: expired,
      [urls[1] as string]: "<html></html>",
    });
    const r = await fetchCoodesh("all", { fetch: impl, delayMs: 0, now });
    expect(r.accepted).toEqual([]);
    expect(r.rejected).toHaveLength(1);
    const bad = router({ "https://coodesh.com/sitemaps/jobs.xml": "<html>mudou</html>" });
    await expect(fetchCoodesh("all", { fetch: bad.impl, delayMs: 0, now })).rejects.toThrow(
      /sitemap inesperado/,
    );
  });

  it("limita a 40 páginas, mais recentes primeiro", async () => {
    const many = Array.from({ length: 60 }, (_, i) => {
      const day = String(1 + (i % 28)).padStart(2, "0");
      return `<url><loc>https://coodesh.com/jobs/v-${i}</loc><lastmod>2026-11-${day}</lastmod></url>`;
    }).join("");
    const routes: Record<string, string> = {
      "https://coodesh.com/sitemaps/jobs.xml": `<urlset>${many}</urlset>`,
    };
    const { impl, calls } = router(routes);
    await fetchCoodesh("all", { fetch: impl, delayMs: 0, now });
    expect(calls).toHaveLength(41);
  });
});

describe("Trampos", () => {
  const list = fx("trampos-list.json");
  it("filtra tecnologia antes do detalhe e mapeia", async () => {
    const { impl, calls } = router({
      "https://trampos.co/api/v2/opportunities?page=1": list,
      "https://trampos.co/api/v2/opportunities/775132": fx("trampos-detail.json"),
      // páginas 2.. vazias: encerra pelo total_pages do fixture? o fixture diz 15; página vazia para.
      "https://trampos.co/api/v2/opportunities?page=2": '{"opportunities":[]}',
    });
    const r = await fetchTrampos("all", { fetch: impl, delayMs: 0 });
    expect(calls.map((c) => c.url)).toEqual([
      "https://trampos.co/api/v2/opportunities?page=1",
      "https://trampos.co/api/v2/opportunities?page=2",
      "https://trampos.co/api/v2/opportunities/775132",
    ]);
    expect(JSON.stringify(calls[0]?.headers)).toContain("careerops-personal/0.1");
    expect(r.rejected).toEqual([]);
    expect(r.accepted).toHaveLength(1);
    expect(r.accepted[0]?.job).toMatchObject({
      sourceId: "trampos",
      externalId: "775132",
      company: "Econverse Digital",
      title: "Desenvolvedor(a) Front-end Sênior - Shopify",
      url: "https://trampos.co/oportunidades/775132",
    });
    expect(r.accepted[0]?.facts).toMatchObject({
      workMode: "hybrid",
      seniority: "senior",
      location: "São Paulo, SP",
      postedAt: "2026-11-22T14:50:06.000Z",
    });
    expect(r.accepted[0]?.job.description).toContain("Liquid");
  });

  it("erro claro se o formato mudou", async () => {
    const { impl } = router({ "https://trampos.co/api/v2/opportunities?page=1": '{"x":1}' });
    await expect(fetchTrampos("all", { fetch: impl, delayMs: 0 })).rejects.toThrow(
      /lista de vagas ausente/,
    );
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fetchProgramathor, fetchWeworkremotely } from "../src/index.ts";
import { parseRssItems } from "../src/rss.ts";

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}.xml`, import.meta.url), "utf8");

function fakeFetch(body: string, status = 200) {
  const calls: Array<{ url: string; headers: unknown }> = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), headers: init?.headers });
    return new Response(body, { status });
  }) as typeof fetch;
  return { impl, calls };
}

const feed = (...items: string[]) =>
  `<rss version="2.0"><channel><title>x</title>${items.map((i) => `<item>${i}</item>`).join("")}</channel></rss>`;

describe("parseRssItems", () => {
  it("lê vários itens e ignora o canal", () => {
    const items = parseRssItems(feed("<title>A</title>", "<title>B</title><link>u</link>"));
    expect(items).toEqual([{ title: "A" }, { title: "B", link: "u" }]);
  });

  it("CDATA vira texto literal, sem decodificar entidades dentro dele", () => {
    const [item] = parseRssItems(
      feed(
        "<title><![CDATA[R&D <b>Lead</b> &amp; Co]]></title><description><![CDATA[<p>oi</p>]]></description>",
      ),
    );
    expect(item).toEqual({ title: "R&D <b>Lead</b> &amp; Co", description: "<p>oi</p>" });
  });

  it("decodifica entidades nomeadas e numéricas uma única vez", () => {
    const [item] = parseRssItems(
      feed(
        "<title>A &amp; B &lt;x&gt; &quot;q&quot; &#233; &#x1F600; &amp;lt; &nbsp; &#99999999;</title>",
      ),
    );
    expect(item?.title).toBe('A & B <x> "q" é \u{1F600} &lt; &nbsp; &#99999999;');
  });

  it("campos ausentes, vazios ou auto-fechados ficam de fora; tag repetida mantém a primeira", () => {
    const [item] = parseRssItems(
      feed(
        "<title>T</title><state></state><country/><link>  </link><category>a</category><category>b</category>",
      ),
    );
    expect(item).toEqual({ title: "T", category: "a" });
  });

  it("atributos na tag e namespaces", () => {
    const [item] = parseRssItems(
      `<rss><channel><item rdf="x"><guid isPermaLink="true">g</guid><dc:creator>m</dc:creator></item></channel></rss>`,
    );
    expect(item).toEqual({ guid: "g", "dc:creator": "m" });
  });

  it("sem itens devolve lista vazia", () => {
    expect(parseRssItems("<rss><channel></channel></rss>")).toEqual([]);
  });

  it("item sem </item> encerra a leitura em tempo linear, mantendo os itens anteriores", () => {
    const closed = feed("<title>ok</title>");
    const xml = closed + "<item><title>x</title>".repeat(20_000);
    const t0 = performance.now();
    expect(parseRssItems(xml)).toEqual([{ title: "ok" }]);
    expect(performance.now() - t0).toBeLessThan(500);
  });

  it("muitos itens fechados e tags internas sem fechamento não travam", () => {
    const xml = feed(
      ...Array.from({ length: 5_000 }, (_, i) => `<title>t${i}</title><b><c><link>l${i}</link>`),
    );
    const t0 = performance.now();
    const items = parseRssItems(xml);
    expect(items).toHaveLength(5_000);
    // tag filha sem fechamento encerra o item: campos depois dela se perdem (item malformado)
    expect(items[4_999]).toEqual({ title: "t4999" });
    expect(performance.now() - t0).toBeLessThan(1_000);
  });

  it("item gigante com <br> sem fechamento não fica quadrático", () => {
    const xml = feed(`<title>a</title>${"<br>x".repeat(80_000)}<link>l</link>`);
    const t0 = performance.now();
    expect(parseRssItems(xml)).toEqual([{ title: "a" }]);
    expect(performance.now() - t0).toBeLessThan(500);
  });

  it("<itemX> não é item", () => {
    expect(parseRssItems("<itemX><title>a</title></itemX>")).toEqual([]);
  });
});

describe("ProgramaThor", () => {
  it("mapeia a fixture real e usa a pubDate do item", async () => {
    const { impl, calls } = fakeFetch(fixture("programathor"));
    const r = await fetchProgramathor("jobs", { fetch: impl });
    expect(calls[0]?.url).toBe("https://programathor.com.br/jobs.rss");
    expect(calls[0]?.headers).toMatchObject({ accept: "application/rss+xml, application/xml" });
    expect(r.rejected).toEqual([]);
    expect(r.accepted).toHaveLength(4);
    expect(r.accepted[1]).toEqual({
      job: {
        sourceId: "programathor",
        externalId:
          "http://programathor.com.br/jobs/33953-desenvolvedor-a-android-kotlin-node-js-pleno",
        company: "ProgramaThor",
        title: "Desenvolvedor(a) Android Kotlin + Node.js Pleno",
        url: "http://programathor.com.br/jobs/33953-desenvolvedor-a-android-kotlin-node-js-pleno",
        description: expect.stringContaining("trade marketing"),
      },
      facts: { seniority: "pleno", postedAt: "2026-12-03T18:08:32.000Z" },
    });
  });

  it("título com muitas hashtags é cortado em tempo linear", async () => {
    const tags = " #a".repeat(30) + " #";
    const body = feed(
      `<title>Vaga: Dev Pleno${tags}</title><link>http://x.io/jobs/1</link><description>d</description>`,
    );
    const t0 = performance.now();
    const r = await fetchProgramathor("jobs", { fetch: fakeFetch(body).impl });
    expect(performance.now() - t0).toBeLessThan(50);
    expect(r.accepted[0]?.job.title).toBe("Dev Pleno");
  });

  it("hashtags não definem senioridade; o título sim", async () => {
    const r = await fetchProgramathor("jobs", { fetch: fakeFetch(fixture("programathor")).impl });
    expect(r.accepted[2]?.job.title).toBe(
      "Lead Full-stack Engineer .NET + React.js + Azure (USD-based pay)",
    );
    expect(r.accepted[2]?.facts.seniority).toBe("lead"); // #Júnior do feed é ignorado
  });

  it("options.company tem precedência sobre o fallback", async () => {
    const r = await fetchProgramathor("jobs", {
      fetch: fakeFetch(fixture("programathor")).impl,
      company: "Outra",
    });
    expect(r.accepted[0]?.job.company).toBe("Outra");
  });

  it("item sem link ou título vai para rejected", async () => {
    const body = feed("<title>Vaga: Sem link</title>", "<link>http://x.io/jobs/1</link>");
    const r = await fetchProgramathor("jobs", { fetch: fakeFetch(body).impl });
    expect(r.accepted).toEqual([]);
    expect(r.rejected.map((x) => x.index)).toEqual([0, 1]);
  });

  it("board fora da allowlist lança erro sem requisição", async () => {
    const { impl, calls } = fakeFetch("");
    await expect(fetchProgramathor("../x", { fetch: impl })).rejects.toThrow("board inválido");
    expect(calls).toEqual([]);
  });

  it("HTTP não-2xx vira erro", async () => {
    await expect(fetchProgramathor("jobs", { fetch: fakeFetch("", 503).impl })).rejects.toThrow(
      "HTTP 503",
    );
  });
});

describe("We Work Remotely", () => {
  const board = "remote-full-stack-programming-jobs";

  it("mapeia a fixture real: empresa/cargo do título, region em location, remoto", async () => {
    const { impl, calls } = fakeFetch(fixture("weworkremotely"));
    const r = await fetchWeworkremotely(board, { fetch: impl });
    expect(calls[0]?.url).toBe(`https://weworkremotely.com/categories/${board}.rss`);
    expect(r.rejected).toEqual([]);
    expect(r.accepted).toHaveLength(4);
    expect(r.accepted[0]).toEqual({
      job: {
        sourceId: "weworkremotely",
        externalId: "https://weworkremotely.com/remote-jobs/celonis-senior-value-engineer",
        company: "Celonis",
        title: "Senior Value Engineer",
        url: "https://weworkremotely.com/remote-jobs/celonis-senior-value-engineer",
        description: expect.stringContaining("<strong>Headquarters:</strong>"),
      },
      facts: {
        seniority: "senior",
        location: "Anywhere in the World",
        workMode: "remote",
        postedAt: "2026-12-03T18:32:50.000Z",
      },
    });
  });

  it("USA Only fica só em location e a vaga continua aceita", async () => {
    const r = await fetchWeworkremotely(board, {
      fetch: fakeFetch(fixture("weworkremotely")).impl,
    });
    expect(r.accepted[1]?.facts).toMatchObject({ location: "USA Only", workMode: "remote" });
  });

  it("separa só no primeiro ': ' e decodifica entidades do título", async () => {
    const body = feed(
      "<title>Docker: Manager, Infra &amp; Platform: West</title><link>https://x.io/1</link><guid>g1</guid><description>d</description>",
    );
    const r = await fetchWeworkremotely(board, { fetch: fakeFetch(body).impl });
    expect(r.accepted[0]?.job).toMatchObject({
      company: "Docker",
      title: "Manager, Infra & Platform: West",
      externalId: "g1",
    });
  });

  it("título sem ': ' usa options.company; sem ela o item é rejeitado", async () => {
    const body = feed(
      "<title>Engineer</title><link>https://x.io/1</link><description>d</description>",
    );
    const ok = await fetchWeworkremotely(board, { fetch: fakeFetch(body).impl, company: "WWR" });
    expect(ok.accepted[0]?.job).toMatchObject({ company: "WWR", title: "Engineer" });
    const bad = await fetchWeworkremotely(board, { fetch: fakeFetch(body).impl });
    expect(bad.rejected[0]?.reason).toContain("company");
  });

  it("sem region nem data: location e postedAt omitidos, modalidade remota mantida", async () => {
    const body = feed(
      "<title>A: Dev</title><link>https://x.io/1</link><description>d</description>",
    );
    const r = await fetchWeworkremotely(board, { fetch: fakeFetch(body).impl });
    expect(r.accepted[0]?.facts).toEqual({ workMode: "remote" });
  });

  it("item sem link vai para rejected", async () => {
    const r = await fetchWeworkremotely(board, {
      fetch: fakeFetch(feed("<title>A: Dev</title>")).impl,
    });
    expect(r.rejected[0]?.reason).toContain("url");
  });

  it("board fora da allowlist lança erro sem requisição", async () => {
    const { impl, calls } = fakeFetch("");
    await expect(fetchWeworkremotely("remote-design-jobs", { fetch: impl })).rejects.toThrow(
      "board inválido",
    );
    expect(calls).toEqual([]);
  });
});

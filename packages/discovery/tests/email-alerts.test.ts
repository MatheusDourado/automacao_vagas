import { describe, expect, it } from "vitest";
import {
  type AlertMessage,
  fetchEmailAlerts,
  isBrazilLocation,
  parseAlert,
  plainFromSource,
  readAlertMessages,
} from "../src/index.ts";

const FS = String.fromCharCode(31);
const RS = String.fromCharCode(30);
const msg = (content: string): AlertMessage => ({
  id: "1",
  sender: "x",
  subject: "s",
  date: new Date("2026-12-02T10:00:00Z"),
  content,
});
const fakeExec = (fields: string[][]) =>
  ((_cmd: string, args: string[], opts: { input: string }) => {
    calls.push({ args, input: opts.input });
    return fields.map((f) => f.join(FS) + RS).join("");
  }) as never;
const MIME = [
  "Content-Type: multipart/alternative; boundary=zz",
  "",
  "--zz",
  "Content-Type: text/plain;charset=UTF-8",
  "Content-Transfer-Encoding: quoted-printable",
  "",
  "Dev Caf=C3=A9\r\nCaf=C3=A9 Ltda=\r\n\r\nBrasil",
  "--zz",
  "Content-Type: text/html",
  "",
  "<p>ignorado</p>",
  "--zz--",
].join("\r\n");
const mime = (t: string) => `Content-Type: text/plain; charset=utf-8\n\n${t}`;
const calls: { args: string[]; input: string }[] = [];

describe("readAlertMessages", () => {
  it("passa dias e remetentes por argv (nunca no script) e decodifica registros", () => {
    const m = readAlertMessages(
      { days: 3, senders: ["a@x.com", "y.com"] },
      fakeExec([["42", "A <a@x.com>", "Assunto", "2026-12-2-36000", MIME]]),
    );
    expect(calls.at(-1)?.args).toEqual(["-", "3", "a@x.com", "y.com"]);
    expect(calls.at(-1)?.input).not.toContain("a@x.com");
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({
      id: "42",
      subject: "Assunto",
      content: expect.stringContaining("Café Ltda"),
    });
    expect(m[0]?.date.getHours()).toBe(10);
  });
  it("erro do osascript vira erro claro; entradas inválidas são recusadas", () => {
    const boom = (() => {
      throw Object.assign(new Error("x"), { stderr: "Not authorized to send Apple events" });
    }) as never;
    expect(() => readAlertMessages({ days: 3, senders: ["a"] }, boom)).toThrow(
      /Mail\.app.*Not authorized/,
    );
    expect(() => readAlertMessages({ days: 0, senders: ["a"] }, boom)).toThrow("days");
    expect(() => readAlertMessages({ days: 3, senders: [] }, boom)).toThrow("senders");
  });
});

describe("plainFromSource", () => {
  it("decodifica quoted-printable utf-8 e base64; cai para HTML sem text/plain", () => {
    expect(plainFromSource(MIME)).toBe("Dev Café\nCafé Ltda\nBrasil");
    const b64 = `Content-Type: text/plain; charset=utf-8\nContent-Transfer-Encoding: base64\n\n${Buffer.from("Olá").toString("base64")}\n`;
    expect(plainFromSource(b64)).toBe("Olá");
    const html =
      'Content-Type: text/html\n\n<a href="https://x.com/a?b=1&amp;c=2">Vaga</a><p>Fim</p>';
    expect(plainFromSource(html)).toBe("Vaga\nhttps://x.com/a?b=1&c=2\n\nFim\n");
  });
});

describe("parseAlert", () => {
  it("LinkedIn: título/empresa/local antes da URL; URL canônica sem rastreio", () => {
    const jobs = parseAlert(
      "linkedin",
      msg(
        `Seu alerta de vaga\n\nDesenvolvedor Full Stack\nAcme Ltda\nSão Paulo, SP\nVer vaga: https://www.linkedin.com/comm/jobs/view/3900000001/?trackingId=abc&refId=z\n\nReact Native Developer\nBeta SA · Remoto, Brasil\nView job: https://br.linkedin.com/comm/jobs/view/react-native-developer-at-beta-3900000002?trk=x\n`,
      ),
    );
    expect(jobs.map((j) => j.job.url)).toEqual([
      "https://www.linkedin.com/jobs/view/3900000001",
      "https://www.linkedin.com/jobs/view/3900000002",
    ]);
    expect(jobs[0]?.job).toMatchObject({ title: "Desenvolvedor Full Stack", company: "Acme Ltda" });
    expect(jobs[0]?.facts).toMatchObject({
      location: "São Paulo, SP",
      postedAt: "2026-12-02T10:00:00.000Z",
    });
    expect(jobs[1]?.job).toMatchObject({ title: "React Native Developer", company: "Beta SA" });
    expect(jobs[1]?.facts.location).toBe("Remoto, Brasil");
    expect(jobs[0]?.job.externalId).toMatch(/^[0-9a-f]{24}$/);
  });
  it("mesma vaga com rastreios diferentes gera o mesmo externalId; link repetido não duplica", () => {
    const a = parseAlert(
      "indeed",
      msg(
        "Dev Node\nEmpresa Y\nCuritiba - PR\nhttps://www.indeed.com/rc/clk?jk=0123abcd&fccid=1\nhttps://www.indeed.com/rc/clk?jk=0123abcd&x=2",
      ),
    );
    const b = parseAlert(
      "indeed",
      msg("Dev Node\nEmpresa Y\nCuritiba - PR\nhttps://br.indeed.com/viewjob?jk=0123abcd"),
    );
    expect(a).toHaveLength(1);
    expect(a[0]?.job.externalId).toBe(b[0]?.job.externalId);
    expect(a[0]?.job.url).toBe("https://www.indeed.com/viewjob?jk=0123abcd");
  });
  it.each([
    [
      "glassdoor",
      "https://www.glassdoor.com.br/job-listing/dev-acme-JV_IC123.htm?jl=99&utm=1",
      "https://www.glassdoor.com/job-listing/dev-acme-JV_IC123.htm?jl=99",
    ],
    [
      "catho",
      "https://www.catho.com.br/vagas/desenvolvedor/1234567/?utm=a",
      "https://www.catho.com.br/vagas/desenvolvedor/1234567/",
    ],
    [
      "infojobs",
      "https://www.infojobs.com.br/vaga-de-dev-em-sao-paulo__123.aspx?x=1",
      "https://www.infojobs.com.br/vaga-de-dev-em-sao-paulo__123.aspx",
    ],
    [
      "vagascom",
      "https://www.vagas.com.br/vagas/v2345678/dev-java?utm=1",
      "https://www.vagas.com.br/vagas/v2345678",
    ],
    ["gupy", "https://Acme.gupy.io/jobs/777?jobBoardSource=email", "https://acme.gupy.io/jobs/777"],
  ])("%s", (board, url, canon) => {
    const jobs = parseAlert(board, msg(`Engenheiro de Software\nEmpresa Z\nRecife, PE\n${url}`));
    expect(jobs.map((j) => j.job.url)).toEqual([canon]);
    expect(jobs[0]?.job.company).toBe("Empresa Z");
  });
  it("formato desconhecido gera zero vagas", () => {
    expect(parseAlert("linkedin", msg("Olá, sem links de vaga"))).toEqual([]);
    expect(parseAlert("linkedin", msg("https://www.linkedin.com/jobs/view/1"))).toEqual([]);
  });
});

describe("fetchEmailAlerts", () => {
  const body =
    "Dev Go\nEmpresa A\nSão Paulo, SP\nhttps://www.linkedin.com/jobs/view/1\nDev Rust\nEmpresa B\nLisboa, Portugal\nhttps://www.linkedin.com/jobs/view/2";
  const exec = fakeExec([
    ["1", "s", "a", "2026-12-2-100", mime(body)],
    ["2", "s", "b", "2026-12-2-100", mime("nada")],
  ]);
  it("conta rejeitadas sem expor corpo e filtra por Brasil sob onlyBrazil", async () => {
    const all = await fetchEmailAlerts("linkedin", { senders: ["l"], exec });
    expect(all.accepted).toHaveLength(2);
    expect(all.rejected).toEqual([
      { index: 1, reason: "formato de e-mail desconhecido", raw: { id: "2" } },
    ]);
    const br = await fetchEmailAlerts("linkedin", { senders: ["l"], exec, onlyBrazil: true });
    expect(br.accepted.map((a) => a.job.company)).toEqual(["Empresa A"]);
  });
  it("board inválido", async () => {
    await expect(fetchEmailAlerts("x", { senders: ["l"], exec })).rejects.toThrow("board");
  });
});

describe("isBrazilLocation", () => {
  it.each([
    "Brasil",
    "Remote - Brazil",
    "São Paulo, SP",
    "Belo Horizonte",
    "Curitiba - PR",
    "Remoto (Brasil)",
    "Florianópolis, SC",
    "Belém - PA",
  ])("sim: %s", (l) => expect(isBrazilLocation(l)).toBe(true));
  it.each([
    "Lisboa, Portugal",
    "Austin, TX",
    "Remote",
    "",
    "Sao Paulo Street, London",
    "Boston, MA",
    "Philadelphia, PA",
    "Charleston, SC",
  ])("não: %s", (l) => expect(isBrazilLocation(l)).toBe(false));
  it("undefined", () => expect(isBrazilLocation(undefined)).toBe(false));
});

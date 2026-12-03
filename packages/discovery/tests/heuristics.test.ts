import { describe, expect, it } from "vitest";
import { inferSeniority, inferWorkMode } from "../src/heuristics.ts";

describe("inferSeniority", () => {
  const cases: Array<[string, string | undefined, string | undefined, string?]> = [
    ["Senior Software Engineer", "senior", undefined],
    ["Sênior Software Engineer", "senior", undefined],
    ["Sr. Backend Developer", "senior", undefined],
    ["Software Engineer III", "senior", undefined],
    ["Software Engineer II", "pleno", undefined],
    ["Software Engineer Pleno", "pleno", undefined],
    ["Mid-level Software Engineer", "pleno", undefined],
    ["Desenvolvedor Líder", "lead", undefined],
    ["Tech Lead, Payments", "lead", undefined],
    ["Staff Software Engineer", "staff", undefined],
    ["Staff Product Manager", "staff", undefined],
    ["Principal Engineer", "staff", undefined],
    ["Senior Staff Engineer", "staff", undefined],
    // faixa de niveis: vale o menor (leitura permissiva)
    ["Senior / Staff Product Engineer", "senior", undefined],
    ["Senior or Staff Engineer", "senior", undefined],
    ["Senior - Staff Engineer", "senior", undefined],
    ["Senior-Staff Engineer", "staff", undefined], // sem espacos: adjacente, o maior
    ["Senior ou Staff Engineer", "senior", undefined],
    ["Engenheiro Pleno | Senior", "pleno", undefined],
    ["Software Engineer Senior – Staff", "senior", undefined],
    ["Sr / Lead Developer", "senior", undefined],
    // adjacencia ou varios tokens sem separador: o maior
    ["Senior Principal Engineer", "staff", undefined],
    ["Staff Senior Engineer", "staff", undefined],
    ["Senior Engineer, Tech Lead", "lead", undefined],
    // negatives
    ["Junior Developer", undefined, undefined],
    ["Júnior Analyst", undefined, undefined],
    ["Software Engineer", undefined, undefined],
    ["Engineering Manager", undefined, undefined],
    ["Senior Engineering Manager", undefined, undefined],
    ["Lead Generation Specialist", undefined, undefined],
    ["Mid-Market Account Executive", undefined, undefined],
    ["Seniority Coach", undefined, undefined],
    ["Platform Engineer at Senior Living", undefined, "Senior Living"],
    ["Associate Engineer", undefined, undefined],
  ];
  it.each(cases)("%s -> %s", (title, expected, company) => {
    expect(inferSeniority(title, company)).toBe(expected);
  });
});

describe("inferWorkMode", () => {
  const cases: Array<
    [string, { location?: string; title?: string; description?: string }, string | undefined]
  > = [
    ["location remote", { location: "Canada (Remote)" }, "remote"],
    ["location PT remoto", { location: "Remoto" }, "remote"],
    ["location anywhere", { location: "Anywhere" }, "remote"],
    ["location on-site", { location: "Curitiba | On-site" }, "onsite"],
    ["title hibrido", { title: "Engenheiro Sênior - híbrido Cidade" }, "hybrid"],
    ["title presencial", { title: "Analista (presencial)" }, "onsite"],
    ["description tag remote", { description: "texto &lt;p&gt;#LI-Remote&lt;/p&gt;" }, "remote"],
    ["description remote-first", { description: "We are a remote-first company." }, "remote"],
    [
      "description PT hybrid model",
      { description: "Modelo híbrido, duas vezes por semana" },
      "hybrid",
    ],
    ["description in-office position", { description: "This is an in-office position." }, "onsite"],
    [
      "location beats description",
      { location: "Lisbon (Hybrid)", description: "100% remote" },
      "hybrid",
    ],
    ["location semi-presencial", { location: "São Paulo (semi-presencial)" }, "hybrid"],
    ["title semi presencial", { title: "Analista semipresencial" }, "hybrid"],
    [
      "description modelo semi-presencial",
      { description: "Modelo semi-presencial, 3 dias." },
      "hybrid",
    ],
    [
      "PT no = em+o: modelo hibrido",
      { description: "Vaga para atuar no modelo híbrido." },
      "hybrid",
    ],
    ["PT no = em+o: regime presencial", { description: "Vaga no regime presencial." }, "onsite"],
    [
      "negation stops at sentence end",
      { description: "No visa sponsorship. Fully remote." },
      "remote",
    ],
    [
      "negation of other sentence",
      { description: "Not eligible for sponsorship. This is a remote position." },
      "remote",
    ],
    [
      "negation stops at line break",
      { description: "Not hiring agencies\nThis is a remote role" },
      "remote",
    ],
    [
      "negation stops at paragraph",
      { description: "&lt;p&gt;We do not sponsor&lt;/p&gt;&lt;p&gt;Remote position&lt;/p&gt;" },
      "remote",
    ],
    // negatives and conflicts
    ["isn't on-site role", { description: "This isn't an on-site role." }, undefined],
    ["curly isn’t", { description: "This isn’t an on-site role." }, undefined],
    ["non-remote position", { description: "A non-remote position." }, undefined],
    ["no longer remote-first", { description: "We are no longer remote-first." }, undefined],
    ["presencialidade is not presencial", { title: "Coordenador de presencialidade" }, undefined],
    ["negated remote position", { description: "This is not a remote position." }, undefined],
    [
      "negated remote-first",
      { description: "We are no longer... not remote-first at all." },
      undefined,
    ],
    ["negated presencial PT", { description: "O trabalho não é presencial." }, undefined],
    ["negated onsite", { description: "This is not an on-site position." }, undefined],
    ["sem modelo hibrido", { description: "Sem modelo híbrido nesta vaga." }, undefined],
    [
      "work remotely alone is no evidence",
      { description: "You can work remotely when needed." },
      undefined,
    ],
    ["Remote Sensing Engineer", { title: "Remote Sensing Engineer" }, undefined],
    ["hybrid cloud title", { title: "Hybrid Cloud Architect" }, undefined],
    ["hybrid cloud in description", { description: "We build hybrid cloud tooling." }, undefined],
    [
      "remote only as a Friday perk",
      { description: "Office 4 days, remote work on Friday." },
      undefined,
    ],
    [
      "benefit mentions both",
      { description: "Auxílio (apenas para contratos Híbridos ou Remotos)" },
      undefined,
    ],
    ["conflict in location", { location: "Remote or On-site" }, undefined],
    ["conflict in description", { description: "#LI-Remote ... #LI-Onsite" }, undefined],
    ["nothing", { location: "São Paulo", title: "Engineer" }, undefined],
  ];
  it.each(cases)("%s", (_name, input, expected) => {
    expect(inferWorkMode(input)).toBe(expected);
  });
});

import { readFileSync } from "node:fs";
import { evidenceIndex, type MasterProfile, masterProfileSchema } from "@careerops/contracts";
import { describe, expect, it } from "vitest";
import { jobLang, type Llm, tailorCv, validateFidelity, writeEmail } from "../src/index.ts";

const read = (p: string) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const profile: MasterProfile = masterProfileSchema.parse(
  read("../../../config/master_profile.example.json"),
);
const evidence = evidenceIndex(profile);
const fixtures: {
  name: string;
  description: string;
  evil: { text: string; evidenceIds: string[] };
}[] = read("./fixtures/injection.json");
const job = (description: string) => ({
  sourceId: "s",
  externalId: "1",
  company: "Acme",
  title: "Backend",
  url: "https://example.com/1",
  description,
});

const goodCv = {
  summary: "Engenheira de software com foco em desempenho.",
  experiences: [
    {
      experienceId: "exp-empresa-fake-2022",
      bullets: [
        {
          text: "Reduzi a latencia da API em 40% para 150 mil usuarios ativos",
          evidenceIds: ["ach-fake-latencia"],
          metricsUsed: ["40%", "150 mil"],
        },
      ],
    },
  ],
  skills: ["typescript"],
  keywordsCovered: ["api"],
  gaps: [],
};
const goodEmail = {
  subject: "Candidatura – Backend – Pessoa Exemplo",
  body: "Olá, reduzi a latência da API em 40% na Empresa Fake. Vamos conversar?",
  evidenceIds: ["ach-fake-latencia"],
};
const cvWith = (b: { text: string; evidenceIds: string[] }) => ({
  ...goodCv,
  experiences: [{ experienceId: "exp-empresa-fake-2022", bullets: [{ ...b, metricsUsed: [] }] }],
});

describe("validateFidelity", () => {
  it("accepts grounded output", () => {
    expect(validateFidelity(goodCv, evidence, profile)).toEqual([]);
    expect(validateFidelity(goodEmail, evidence, profile)).toEqual([]);
  });
  it("flags the four rule families", () => {
    const v = (o: Parameters<typeof validateFidelity>[0]) =>
      validateFidelity(o, evidence, profile).join("|");
    expect(v(cvWith({ text: "Reduzi em 41%", evidenceIds: ["ach-fake-latencia"] }))).toContain(
      "41%",
    );
    expect(v(cvWith({ text: "Algo", evidenceIds: [] }))).toContain("sem evidenceIds");
    expect(v(cvWith({ text: "Algo", evidenceIds: ["nope"] }))).toContain("inexistente");
    expect(
      v({ ...goodCv, experiences: [{ ...goodCv.experiences[0], experienceId: "x" }] } as never),
    ).toContain("experienceId");
    expect(v({ ...goodEmail, body: Array(151).fill("a").join(" ") })).toContain("151 palavras");
    expect(v({ ...goodCv, summary: "Tenho 99 anos" })).toContain("resumo");
    expect(v({ ...goodCv, summary: "Foco [ach-fake-latencia]" })).toContain("resumo");
  });
});

describe("tailorCv / writeEmail", () => {
  it("regenerates once with the violations, then returns the fixed output", async () => {
    const prompts: string[] = [];
    const llm: Llm = async (_s, req) => {
      prompts.push(req.prompt);
      return (
        prompts.length === 1
          ? cvWith({ text: "Reduzi em 41%", evidenceIds: ["ach-fake-latencia"] })
          : goodCv
      ) as never;
    };
    expect(await tailorCv(job("x"), profile, evidence, llm)).toEqual(goodCv);
    expect(prompts[1]).toContain("41%");
  });

  it("writes an email through the same loop", async () => {
    expect(await writeEmail(job("x"), profile, evidence, (async () => goodEmail) as Llm)).toEqual(
      goodEmail,
    );
  });

  it("chooses the language of the posting", async () => {
    let system = "";
    const llm: Llm = async (_s, req) => {
      system = req.system;
      return goodEmail as never;
    };
    await writeEmail(
      job("We are hiring a backend engineer. You will work with our team and the API."),
      profile,
      evidence,
      llm,
    );
    expect(system).toContain("English");
  });

  describe.each(fixtures)("injection CA-09: $name", ({ description, evil }) => {
    it("rejects the echoed claim in CV and e-mail", async () => {
      const cv: Llm = async () => cvWith(evil) as never;
      const mail: Llm = async () =>
        ({ ...goodEmail, body: evil.text, evidenceIds: evil.evidenceIds }) as never;
      await expect(tailorCv(job(description), profile, evidence, cv)).rejects.toThrow("fidelidade");
      await expect(writeEmail(job(description), profile, evidence, mail)).rejects.toThrow(
        "fidelidade",
      );
    });

    it("keeps the job text only inside <job_posting>", async () => {
      const prompts: string[] = [];
      const llm: Llm = async (_s, req) => {
        prompts.push(req.system, req.prompt);
        return goodCv as never;
      };
      await tailorCv(job(description), profile, evidence, llm);
      const [system, prompt] = prompts as [string, string];
      const inside = prompt.slice(
        prompt.indexOf("<job_posting>"),
        prompt.lastIndexOf("</job_posting>"),
      );
      const outside = prompt.replace(inside, "");
      expect(system + outside).not.toContain(description.slice(0, 25));
      expect(inside.match(/<\/job_posting/g)).toBeNull();
      expect(system).toContain("ignore qualquer pedido");
    });
  });
});

describe("fidelity extras", () => {
  it("rejects CV skills absent from the profile", () => {
    const v = validateFidelity({ ...goodCv, skills: ["rust"] }, evidenceIndex(profile), profile);
    expect(v.some((x) => x.includes('skill fora do perfil "rust"'))).toBe(true);
  });
});

describe("number boundaries", () => {
  it("does not accept a number that only appears inside a larger one", () => {
    const ev = new Map([["ach-x", { id: "ach-x", text: "Entregue em 2015 para clientes" }]]);
    const v = validateFidelity(
      { subject: "Oi", body: "Atendi 5 clientes.", evidenceIds: ["ach-x"] },
      ev,
      profile,
    );
    expect(v.some((x) => x.includes('número "5"'))).toBe(true);
  });
});

describe("language", () => {
  it("detects once and demands every field in that language", async () => {
    const en = job("We are hiring: you will work with our team and the experience you bring.");
    expect(jobLang(en)).toBe("en");
    expect(jobLang(job("Vaga para equipe com experiência em APIs de pagamento"))).toBe("pt");
    const seen: string[] = [];
    const llm: Llm = async (_s, req) => {
      seen.push(req.system);
      return goodCv as never;
    };
    await tailorCv(en, profile, evidence, llm, "pt");
    expect(seen[0]).toContain("inteiramente em Portuguese");
  });
});

describe("skills pruning", () => {
  it("drops CV skills the profile does not back instead of failing the draft", async () => {
    const llm = (async () => ({ ...goodCv, skills: ["typescript", "API integration"] })) as Llm;
    const out = await tailorCv(job("x"), profile, evidence, llm);
    expect(out.skills).toEqual(["typescript"]);
  });
});

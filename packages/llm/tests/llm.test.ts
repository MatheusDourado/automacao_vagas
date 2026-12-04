import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  type Exec,
  extractJsonObject,
  makeCodexRunner,
  parseEnvelope,
  runJson,
  runJsonWithFallback,
} from "../src/index.ts";

const schema = z.object({ a: z.number() });
const req = { system: "s", prompt: "p" };

describe("runJson", () => {
  it("extracts the JSON object from surrounding prose and braces in strings", async () => {
    const r = await runJson(schema, req, async () => 'Claro!\n```json\n{"a": 1, "t": "}{"}\n```');
    expect(r).toEqual({ a: 1 });
  });

  it("retries once with the validation error appended", async () => {
    const prompts: string[] = [];
    const r = await runJson(schema, req, async (q) => {
      prompts.push(q.prompt);
      return prompts.length === 1 ? '{"a":"x"}' : '{"a":2}';
    });
    expect(r.a).toBe(2);
    expect(prompts[1]).toContain("a:");
  });

  it("throws after the second invalid answer", async () => {
    let calls = 0;
    await expect(runJson(schema, req, async () => (calls++, "nada"))).rejects.toThrow("no JSON");
    expect(calls).toBe(2);
  });
});

describe("envelope", () => {
  it("reads .result and rejects error envelopes", () => {
    expect(parseEnvelope('{"type":"result","result":"oi"}')).toBe("oi");
    expect(() => parseEnvelope('{"is_error":true,"result":"x"}')).toThrow();
  });
  it("throws on unbalanced input", () => expect(() => extractJsonObject('{"a":')).toThrow());
});

const fakeExec =
  (
    answer: string | null,
    code = 0,
    calls: { args: string[]; input: string; cwd: string }[] = [],
  ): Exec =>
  async (_cmd, args, o) => {
    calls.push({ args, input: o.input, cwd: o.cwd });
    if (answer !== null) writeFileSync(args[args.indexOf("-o") + 1] as string, answer);
    return { code, stdout: "noise", stderr: "boom" };
  };

describe("codex runner", () => {
  it("reads the last-message file; read-only sandbox, stdin prompt, rules before job", async () => {
    const calls: { args: string[]; input: string; cwd: string }[] = [];
    const out = await makeCodexRunner(fakeExec(' {"a":1} \n', 0, calls))({
      system: "RULES",
      prompt: "<job_posting>x</job_posting>",
      model: "m1",
    });
    expect(out).toBe('{"a":1}');
    const c = calls[0];
    expect(c?.args).toEqual(
      expect.arrayContaining([
        "exec",
        "-s",
        "read-only",
        "--ephemeral",
        "--ignore-user-config",
        "--ignore-rules",
        "-m",
        "m1",
        "-",
      ]),
    );
    expect(c?.input.indexOf("RULES")).toBeLessThan(c?.input.indexOf("<job_posting>") ?? 0);
    expect(c?.cwd).not.toContain("automacao_vagas");
  });
  it("rejects non-zero exit and empty output", async () => {
    await expect(makeCodexRunner(fakeExec('{"a":1}', 1))(req)).rejects.toThrow("codex exited 1");
    await expect(makeCodexRunner(fakeExec(null))(req)).rejects.toThrow("empty");
  });
});

describe("runJsonWithFallback", () => {
  const ok = async () => '{"a":1}';
  const bad = async () => "nada";
  const boom = async () => {
    throw new Error("spawn codex ENOENT");
  };
  const P = (runner: typeof ok) => ({ name: "codex" as const, runner });
  const S = (runner: typeof ok) => ({ name: "claude" as const, runner });

  it("uses codex when it works", async () => {
    expect(await runJsonWithFallback(schema, req, P(ok), S(boom))).toEqual({
      value: { a: 1 },
      provider: "codex",
      fallback: false,
    });
  });
  it("falls back to claude when codex errors", async () => {
    const logs: string[] = [];
    const r = await runJsonWithFallback(schema, req, P(boom), S(ok), (m) => logs.push(m));
    expect(r).toEqual({ value: { a: 1 }, provider: "claude", fallback: true });
    expect(logs[0]).toContain("ENOENT");
  });
  it("falls back when codex JSON stays invalid after its retry", async () => {
    let calls = 0;
    const r = await runJsonWithFallback(
      schema,
      req,
      P(async () => (calls++, "nada")),
      S(ok),
    );
    expect(calls).toBe(2);
    expect(r.provider).toBe("claude");
  });
  it("throws when both fail", async () => {
    await expect(runJsonWithFallback(schema, req, P(boom), S(bad))).rejects.toThrow("no JSON");
  });
});

import { describe, expect, it } from "vitest";
import { z } from "zod";
import { extractJsonObject, parseEnvelope, runJson } from "../src/index.ts";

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

import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import type { z } from "zod";

export type LlmRequest = { system: string; prompt: string; model?: string };
/** Returns the model's raw text answer. */
export type Runner = (req: LlmRequest) => Promise<string>;

/** The `claude -p --output-format json` envelope carries the answer in `.result`. */
export function parseEnvelope(stdout: string): string {
  const env = JSON.parse(stdout) as { is_error?: boolean; result?: unknown };
  if (env.is_error || typeof env.result !== "string")
    throw new Error("claude CLI returned an error envelope");
  return env.result;
}

export const claudeRunner: Runner = ({ system, prompt, model }) =>
  new Promise((resolve, reject) => {
    const args = [
      "-p",
      "--output-format",
      "json",
      "--model",
      model ?? "sonnet",
      "--max-turns",
      "1",
    ];
    args.push("--system-prompt", system, "--tools", "");
    // cwd outside the repo: the job text must not reach a session that can read project files.
    const child = spawn("claude", args, { cwd: tmpdir(), timeout: 180_000 });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => {
      out += d;
    });
    child.stderr.on("data", (d) => {
      err += d;
    });
    child.on("error", reject);
    child.on("close", (code, signal) => {
      if (code !== 0)
        return reject(new Error(`claude exited ${code ?? signal}: ${err.slice(0, 300)}`));
      try {
        resolve(parseEnvelope(out));
      } catch (e) {
        reject(e);
      }
    });
    child.stdin.end(prompt);
  });

/** First balanced {...} in the text, string-aware. */
export function extractJsonObject(text: string): string {
  const start = text.indexOf("{");
  let depth = 0;
  let inStr = false;
  for (let i = start; start >= 0 && i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (c === "\\") i++;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return text.slice(start, i + 1);
  }
  throw new Error("no JSON object found in model output");
}

function parse<T>(schema: z.ZodType<T>, text: string): T {
  const json = JSON.parse(extractJsonObject(text));
  const r = schema.safeParse(json);
  if (!r.success)
    throw new Error(r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  return r.data;
}

export async function runJson<T>(
  schema: z.ZodType<T>,
  req: LlmRequest,
  runner: Runner = claudeRunner,
): Promise<T> {
  const first = await runner(req);
  try {
    return parse(schema, first);
  } catch (error) {
    const prompt = `${req.prompt}\n\nSua resposta anterior foi inválida: ${(error as Error).message}\nResponda somente com um objeto JSON válido conforme o schema.`;
    return parse(schema, await runner({ ...req, prompt }));
  }
}

import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

export type ExecResult = { code: number | null; stdout: string; stderr: string };
export type Exec = (
  cmd: string,
  args: string[],
  opts: { input: string; cwd: string; timeout: number },
) => Promise<ExecResult>;

export const defaultExec: Exec = (cmd, args, { input, cwd, timeout }) =>
  new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, timeout });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => {
      stdout += d;
    });
    child.stderr.on("data", (d) => {
      stderr += d;
    });
    child.on("error", reject);
    child.on("close", (code, signal) =>
      resolve({ code: code ?? (signal ? -1 : 0), stdout, stderr }),
    );
    child.stdin.on("error", () => {}); // CLI may exit before reading stdin; the exit code reports it
    child.stdin.end(input);
  });

/**
 * OpenAI Codex CLI, non-interactive. Prompt goes by stdin (`-`); the answer is read from the
 * `--output-last-message` file, not parsed from stdout. Read-only sandbox, empty temp cwd (no repo access).
 * The CLI has no `--system-prompt`, so the rules are prepended and the untrusted <job_posting> stays in `prompt`.
 */
export function makeCodexRunner(exec: Exec = defaultExec): Runner {
  return async ({ system, prompt, model }) => {
    const dir = mkdtempSync(join(tmpdir(), "orca-codex-"));
    const outFile = join(dir, "last.txt");
    const args = [
      "exec",
      "-s",
      "read-only",
      "--skip-git-repo-check",
      "--ephemeral",
      // The user's config.toml enables plugins (browser, computer-use, github...): a prompt-injected
      // job posting must not reach them. Auth still comes from CODEX_HOME.
      "--ignore-user-config",
      "--ignore-rules",
      "--color",
      "never",
      "-o",
      outFile,
    ];
    if (model) args.push("-m", model);
    args.push("-");
    try {
      const r = await exec("codex", args, {
        input: `${system}\n\n---\n\n${prompt}`,
        cwd: dir,
        timeout: 180_000,
      });
      if (r.code !== 0) throw new Error(`codex exited ${r.code}: ${r.stderr.slice(0, 300)}`);
      let text = "";
      try {
        text = readFileSync(outFile, "utf8").trim();
      } catch {
        /* handled below */
      }
      if (!text) throw new Error("codex returned an empty answer");
      return text;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
}
export const codexRunner = makeCodexRunner();

export type Provider = "codex" | "claude";
export type Generated<T> = { value: T; provider: Provider; fallback: boolean };

/**
 * Primary first; ANY failure (spawn error, non-zero exit, timeout, empty output, or invalid JSON/schema
 * after runJson's own single retry) sends the whole request once to the secondary, which gets its own retry.
 * So worst case is 2 calls per provider; the secondary's error is the one thrown.
 */
export async function runJsonWithFallback<T>(
  schema: z.ZodType<T>,
  req: LlmRequest,
  primary: { name: Provider; runner: Runner },
  secondary: { name: Provider; runner: Runner },
  log: (msg: string) => void = () => {},
): Promise<Generated<T>> {
  try {
    return {
      value: await runJson(schema, req, primary.runner),
      provider: primary.name,
      fallback: false,
    };
  } catch (e) {
    log(`${primary.name} falhou, usando ${secondary.name}: ${(e as Error).message.slice(0, 200)}`);
    return {
      value: await runJson(schema, req, secondary.runner),
      provider: secondary.name,
      fallback: true,
    };
  }
}

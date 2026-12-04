import {
  claudeRunner,
  makeCodexRunner,
  type Provider,
  runJson,
  runJsonWithFallback,
} from "../../packages/llm/src/index.ts";

import type { Llm } from "../../packages/writer/src/index.ts";

/**
 * One factory for pipeline, bot and draft_one. ORCA_LLM_PROVIDER = codex (default, Claude as fallback) | claude.
 * Create one per draft: `generator()` reports what produced that draft (any fallback call => claude).
 */
export function createLlm(env = process.env, log: (m: string) => void = (m) => console.error(m)) {
  const claudeModel = env.ORCA_LLM_MODEL || undefined;
  const codexModel = env.ORCA_CODEX_MODEL || undefined;
  const provider: Provider = env.ORCA_LLM_PROVIDER === "claude" ? "claude" : "codex";
  const claude = {
    name: "claude" as const,
    runner: (r: Parameters<typeof claudeRunner>[0]) =>
      claudeRunner({ ...r, ...(claudeModel && { model: claudeModel }) }),
  };
  const codex = {
    name: "codex" as const,
    runner: (r: Parameters<typeof claudeRunner>[0]) =>
      makeCodexRunner()({ ...r, ...(codexModel && { model: codexModel }) }),
  };
  let fellBack = false;
  const llm: Llm = async (schema, req) => {
    if (provider === "claude") return runJson(schema, req, claude.runner);
    const g = await runJsonWithFallback(schema, req, codex, claude, log);
    fellBack ||= g.fallback;
    return g.value;
  };
  const generator = () =>
    provider === "claude" || fellBack
      ? { provider: "claude", model: claudeModel ?? "sonnet", fallback: provider === "codex" }
      : { provider: "codex", model: codexModel ?? "default", fallback: false };
  return { llm, generator };
}

import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";

const ACCOUNT = "careerops";
type Exec = (file: string, args: string[], input?: string) => string;
const run: Exec = (file, args, input) =>
  execFileSync(file, args, {
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    ...(input && { input }),
  });

export const SERVICES = {
  botToken: "careerops.telegram.bot_token",
  chatId: "careerops.telegram.chat_id",
  hmacKey: "careerops.hmac_key",
  dashboardUser: "careerops.dashboard_user",
  dashboardPass: "careerops.dashboard_pass",
  dashboardKey: "careerops.dashboard_key",
  gmailUser: "careerops.gmail_user",
  gmailPassword: "careerops.gmail_app_password",
} as const;

/** Keychain generic password, or undefined when absent. `exec` is injectable for tests. */
export function readSecret(service: string, exec: Exec = run): string | undefined {
  try {
    return (
      exec("security", ["find-generic-password", "-s", service, "-a", ACCOUNT, "-w"]).trim() ||
      undefined
    );
  } catch {
    return undefined;
  }
}

/** Stores via `security -i` stdin so the value never appears in argv. */
export function writeSecret(service: string, value: string, exec: Exec = run): void {
  if (/["\\\s]/.test(service + value)) throw new Error("valor inválido para o Keychain");
  exec("security", ["-i"], `add-generic-password -U -s ${service} -a ${ACCOUNT} -w "${value}"\n`);
}

export function hmacKey(exec: Exec = run): string {
  const existing = readSecret(SERVICES.hmacKey, exec);
  if (existing) return existing;
  const key = randomBytes(32).toString("hex");
  writeSecret(SERVICES.hmacKey, key, exec);
  return key;
}

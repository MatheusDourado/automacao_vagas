import { mailAppSender, smtpSender } from "../../packages/executor/src/index.ts";
import { readSecret, SERVICES } from "../../packages/secrets/src/index.ts";

let warned = false;
/** Gmail SMTP when both Keychain secrets exist (works with the screen locked); Mail.app otherwise. */
export function mailSender() {
  const user = readSecret(SERVICES.gmailUser);
  const password = readSecret(SERVICES.gmailPassword);
  if (user && password) return smtpSender({ user, password });
  if (!warned)
    console.warn("Gmail SMTP não configurado (node scripts/gmail_setup.ts); usando Mail.app");
  warned = true;
  return mailAppSender();
}

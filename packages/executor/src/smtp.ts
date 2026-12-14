import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { MailMessage } from "./index.ts";

export type MimeInput = {
  from: string;
  to: string;
  subject: string;
  body: string;
  attachment: { name: string; data: Buffer };
};

const wrap76 = (b: Buffer) => (b.toString("base64").match(/.{1,76}/g) ?? []).join("\r\n");

// Header values must never carry CR/LF: that would let a subject or address inject headers.
function header(name: string, value: string) {
  if (/[\r\n]/.test(value)) throw new Error(`cabeçalho ${name} contém quebra de linha`);
  return value;
}

// RFC 2047 encoded-words (base64), split on code points so no UTF-8 sequence is cut; <=45 bytes each.
function encodeSubject(subject: string) {
  if (/^[\x20-\x7e]{0,60}$/.test(subject)) return subject;
  const words: string[] = [];
  let cur = "";
  for (const ch of subject) {
    if (Buffer.byteLength(cur + ch) > 45) {
      words.push(cur);
      cur = "";
    }
    cur += ch;
  }
  words.push(cur);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w).toString("base64")}?=`).join("\r\n ");
}

/** RFC 5322 message: text/plain body plus the PDF, as multipart/mixed. Pure except for the random ids. */
export function buildMime(m: MimeInput) {
  const messageId = `<${randomBytes(16).toString("hex")}@careerops.local>`;
  const boundary = `=_careerops_${randomBytes(12).toString("hex")}`;
  const name = header("filename", m.attachment.name).replace(/["\\]/g, "_");
  const lines = [
    `From: ${header("From", m.from)}`,
    `To: ${header("To", m.to)}`,
    `Subject: ${encodeSubject(header("Subject", m.subject))}`,
    `Date: ${new Date().toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: ${messageId}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrap76(Buffer.from(m.body)),
    `--${boundary}`,
    `Content-Type: application/pdf; name="${name}"`,
    "Content-Transfer-Encoding: base64",
    `Content-Disposition: attachment; filename="${name}"`,
    "",
    wrap76(m.attachment.data),
    `--${boundary}--`,
    "",
  ];
  return { mime: lines.join("\r\n"), messageId };
}

type Creds = { user: string; password: string; exec?: typeof execFileSync };

// Credentials travel only in curl's stdin config: never argv (ps) or env.
function curl({ user, password, exec = execFileSync }: Creds, args: string[]) {
  const q = (s: string) => {
    if (/[\r\n]/.test(s)) throw new Error("credencial inválida");
    return s.replace(/[\\"]/g, "\\$&");
  };
  try {
    exec(
      "curl",
      [
        "--silent",
        "--show-error",
        "--fail",
        "--url",
        "smtps://smtp.gmail.com:465",
        "--ssl-reqd",
        ...args,
        "-K",
        "-",
      ],
      {
        input: `user = "${q(user)}:${q(password)}"\n`,
        stdio: ["pipe", "pipe", "pipe"],
        timeout: 60_000,
      },
    );
  } catch (error) {
    const e = error as Error & { status?: number | null; stderr?: Buffer | string };
    const detail = `curl status ${e.status ?? "?"} ${String(e.stderr || e.message)}`;
    throw new Error(
      detail
        .split(password)
        .join("***")
        .replace(/[\w.+-]+@[\w.-]+/g, "***@***")
        .trim()
        .slice(0, 200),
    );
  }
}

/** Headless Gmail SMTP via the macOS curl binary. Returns the Message-ID. */
export const smtpSender =
  (creds: Creds) =>
  (m: MailMessage): string => {
    const { mime, messageId } = buildMime({
      from: creds.user,
      to: m.to,
      subject: m.subject,
      body: m.body,
      attachment: { name: basename(m.attachment), data: readFileSync(m.attachment) },
    });
    const tmp = join(tmpdir(), `careerops-${randomBytes(8).toString("hex")}.eml`);
    try {
      writeFileSync(tmp, mime, { mode: 0o600 });
      curl(creds, ["--mail-from", creds.user, "--mail-rcpt", m.to, "--upload-file", tmp]);
    } finally {
      try {
        unlinkSync(tmp);
      } catch {}
    }
    return messageId;
  };

/** Login-only check (SMTP NOOP after authentication). */
export const verifySmtp = (creds: Creds) => curl(creds, ["-X", "NOOP"]);

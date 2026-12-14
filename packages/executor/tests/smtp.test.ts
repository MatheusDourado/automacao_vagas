import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildMime, smtpSender } from "../src/smtp.ts";

const pdf = Buffer.from(Array.from({ length: 300 }, (_, i) => i % 256));
const base = {
  from: "a@b.c",
  to: "t@b.c",
  subject: "Olá",
  body: "Corpo ç",
  attachment: { name: "cv.pdf", data: pdf },
};

describe("buildMime", () => {
  it("builds headers, multipart structure and a roundtrip-safe attachment", () => {
    const { mime, messageId } = buildMime(base);
    expect(messageId).toMatch(/^<[0-9a-f]{32}@careerops\.local>$/);
    expect(mime).toContain(`Message-ID: ${messageId}\r\n`);
    expect(mime).toMatch(/\r\nDate: \w{3}, \d\d \w{3} \d{4} [\d:]+ \+0000\r\n/);
    const boundary = /boundary="([^"]+)"/.exec(mime)?.[1] ?? "";
    const parts = mime.split(`--${boundary}`);
    expect(parts).toHaveLength(4); // preamble headers, text, pdf, closing "--"
    expect(parts[3]).toBe("--\r\n");
    const [head, text] = [parts[1] ?? "", parts[2] ?? ""];
    expect(Buffer.from(head.split("\r\n\r\n")[1] ?? "", "base64").toString()).toBe("Corpo ç");
    const b64 = text.split("\r\n\r\n")[1]?.trim() ?? "";
    expect(b64.split("\r\n").every((l) => l.length <= 76)).toBe(true);
    expect(Buffer.from(b64.replace(/\r\n/g, ""), "base64").equals(pdf)).toBe(true);
    expect(text).toContain('Content-Disposition: attachment; filename="cv.pdf"');
  });

  it("encodes non-ASCII subjects as RFC 2047 words that decode back", () => {
    const subject = "[TESTE] Atenção: vaga de engenheiro ação ".repeat(3);
    const line =
      /Subject: ([\s\S]*?)\r\nDate:/.exec(buildMime({ ...base, subject }).mime)?.[1] ?? "";
    const words = [...line.matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g)].map((m) =>
      Buffer.from(m[1] ?? "", "base64").toString(),
    );
    expect(words.join("")).toBe(subject);
    expect(buildMime(base).mime).toContain("Subject: =?UTF-8?B?");
  });

  it("rejects CR/LF in header fields", () => {
    for (const k of ["subject", "to", "from"] as const)
      expect(() => buildMime({ ...base, [k]: "x\r\nBcc: v@x.y" })).toThrow("quebra de linha");
  });
});

describe("smtpSender", () => {
  const dir = mkdtempSync(join(tmpdir(), "smtp-"));
  const cv = join(dir, "cv.pdf");
  writeFileSync(cv, pdf);
  const msg = { to: "t@b.c", subject: "S", body: "B", attachment: cv };
  const pw = 'p"w\\secret';

  it("keeps the password out of argv, sends it by stdin, and removes the temp file", () => {
    let tmp = "";
    let seen: [string, string[], { input: string; timeout: number }] | undefined;
    const exec = ((...a: unknown[]) => {
      seen = a as never;
      tmp = (a[1] as string[])[(a[1] as string[]).indexOf("--upload-file") + 1] ?? "";
      expect(existsSync(tmp)).toBe(true);
    }) as never;
    const id = smtpSender({ user: "me@gmail.com", password: pw, exec })(msg);
    expect(id).toMatch(/@careerops\.local>$/);
    expect(seen?.[0]).toBe("curl");
    expect(seen?.[1].join(" ")).not.toContain("secret");
    expect(seen?.[1]).toEqual(expect.arrayContaining(["--mail-rcpt", "t@b.c", "-K", "-"]));
    expect(seen?.[2].input).toBe('user = "me@gmail.com:p\\"w\\\\secret"\n');
    expect(seen?.[2].timeout).toBe(60_000);
    expect(existsSync(tmp)).toBe(false);
  });

  it("masks emails and the password in errors and still deletes the temp file", () => {
    let tmp = "";
    const exec = ((...a: unknown[]) => {
      const args = a[1] as string[];
      tmp = args[args.indexOf("--upload-file") + 1] ?? "";
      throw Object.assign(new Error("x"), {
        status: 67,
        stderr: Buffer.from(`auth failed for me@gmail.com ${pw}`),
      });
    }) as never;
    const run = () => smtpSender({ user: "me@gmail.com", password: pw, exec })(msg);
    expect(run).toThrow("curl status 67 auth failed for ***@*** ***");
    expect(existsSync(tmp)).toBe(false);
  });
});

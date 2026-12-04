import { describe, expect, it } from "vitest";
import { hmacKey, readSecret, writeSecret } from "../src/index.ts";

describe("secrets", () => {
  it("reads via execFile args without a shell and maps failure to undefined", () => {
    const calls: string[][] = [];
    expect(
      readSecret("svc", (f, a) => {
        calls.push([f, ...a]);
        return "tok\n";
      }),
    ).toBe("tok");
    expect(calls[0]).toEqual([
      "security",
      "find-generic-password",
      "-s",
      "svc",
      "-a",
      "careerops",
      "-w",
    ]);
    expect(
      readSecret("svc", () => {
        throw new Error("not found");
      }),
    ).toBeUndefined();
  });
  it("writes through stdin, never argv", () => {
    const seen: { args: string[]; input?: string | undefined }[] = [];
    writeSecret("svc", "s3cret", (_f, args, input) => {
      seen.push({ args, input });
      return "";
    });
    expect(seen[0]?.args).toEqual(["-i"]);
    expect(seen[0]?.input).toContain("-U -s svc -a careerops -w");
    expect(() => writeSecret("svc", 'a"b', () => "")).toThrow();
  });
  it("creates a 32-byte hex hmac key once", () => {
    let stored: string | undefined;
    const exec = (_f: string, args: string[], input?: string) => {
      if (args[0] === "-i") {
        stored = /-w "(.+)"/.exec(input ?? "")?.[1];
        return "";
      }
      if (!stored) throw new Error("missing");
      return stored;
    };
    const key = hmacKey(exec);
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(hmacKey(exec)).toBe(key);
  });
});

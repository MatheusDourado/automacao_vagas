import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const N = 2 ** 15;
const R = 8;
const P = 1;
const maxmem = 128 * N * R * 2;
export const SESSION_SECONDS = 30 * 24 * 3600;

const kdf = (password: string, salt: Buffer, n: number, r: number, p: number) =>
  new Promise<Buffer>((ok, bad) =>
    scrypt(password, salt, 64, { N: n, r, p, maxmem }, (e, k) => (e ? bad(e) : ok(k))),
  );

/** `scrypt$N$r$p$saltB64$hashB64`, the format stored in the Keychain. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64")}$${(await kdf(password, salt, N, R, P)).toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [tag, n, r, p, salt, hash] = stored.split("$");
  if (tag !== "scrypt" || !salt || !hash) return false;
  const want = Buffer.from(hash, "base64");
  try {
    const got = await kdf(password, Buffer.from(salt, "base64"), Number(n), Number(r), Number(p));
    return got.length === want.length && timingSafeEqual(got, want);
  } catch {
    return false;
  }
}

const mac = (key: string, user: string, exp: number) =>
  createHmac("sha256", key).update(`${user}|${exp}`).digest("base64url");

export const signSession = (key: string, user: string, now = Date.now()) => {
  const exp = Math.floor(now / 1000) + SESSION_SECONDS;
  return `${exp}.${mac(key, user, exp)}`;
};

export function validSession(key: string, user: string, cookie: string | undefined, now = Date.now()) {
  const m = /(?:^|;\s*)cs=(\d+)\.([\w-]+)/.exec(cookie ?? "");
  if (!m?.[1] || !m[2] || Number(m[1]) * 1000 < now) return false;
  const a = Buffer.from(m[2]);
  const b = Buffer.from(mac(key, user, Number(m[1])));
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Constant-time string equality (hash first so lengths match). */
export const sameText = (a: string, b: string) =>
  timingSafeEqual(createHmac("sha256", "u").update(a).digest(), createHmac("sha256", "u").update(b).digest());

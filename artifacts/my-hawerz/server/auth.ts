/**
 * Auth for a single-owner hawerz deployment.
 * - Only HAWERZ_SYNC_KEY unlocks cloud APIs (one personal vault).
 * - Rate limits prefer Postgres so they hold across instances.
 * - Origin/Referer is defense-in-depth only, not the real credential.
 * Does not statically import db (keeps telegram route load light).
 */

export const SYNC_HEADER = "x-hawerz-sync-key";
export const MIN_SYNC_KEY_LEN = 16;
/** Public hawerz is single-owner: one vault total. */
export const MAX_APP_STATE_ROWS = 1;

const memoryBuckets = new Map<string, number[]>();

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function sha256HexPortable(message: string): string {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
    0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
    0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
    0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
    0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
    0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const bytes = new TextEncoder().encode(message);
  const bitLen = bytes.length * 8;
  const withPad = new Uint8Array((bytes.length + 9 + 63) & ~63);
  withPad.set(bytes);
  withPad[bytes.length] = 0x80;
  const view = new DataView(withPad.buffer);
  view.setUint32(withPad.length - 4, bitLen >>> 0, false);
  view.setUint32(withPad.length - 8, Math.floor(bitLen / 0x100000000), false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let i = 0; i < withPad.length; i += 64) {
    for (let j = 0; j < 16; j++) w[j] = view.getUint32(i + j * 4, false);
    for (let j = 16; j < 64; j++) {
      const s0 =
        rotr(w[j - 15]!, 7) ^ rotr(w[j - 15]!, 18) ^ (w[j - 15]! >>> 3);
      const s1 =
        rotr(w[j - 2]!, 17) ^ rotr(w[j - 2]!, 19) ^ (w[j - 2]! >>> 10);
      w[j] = (w[j - 16]! + s0 + w[j - 7]! + s1) >>> 0;
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;
    for (let j = 0; j < 64; j++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[j]! + w[j]!) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint32Array([h0, h1, h2, h3, h4, h5, h6, h7]);
  let hex = "";
  for (const word of out) hex += word.toString(16).padStart(8, "0");
  return hex;
}

export function envSyncKey(): string {
  try {
    return String(
      (typeof process !== "undefined" && process.env?.HAWERZ_SYNC_KEY) || "",
    ).trim();
  } catch {
    return "";
  }
}

export function syncKeyConfigured(): boolean {
  const key = envSyncKey();
  return key.length >= MIN_SYNC_KEY_LEN;
}

export function readSyncKey(request: Request): string {
  return (
    request.headers.get(SYNC_HEADER)?.trim() ||
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ||
    ""
  );
}

/** Only the host secret unlocks the single personal vault. */
export function syncKeyOk(request: Request): boolean {
  const provided = readSyncKey(request);
  const expected = envSyncKey();
  if (!provided || !expected) return false;
  if (expected.length < MIN_SYNC_KEY_LEN) return false;
  return safeEqual(provided, expected);
}

/** Stable row id for the deployment vault (deterministic from host secret). */
export function stateRowIdForKey(key: string): string {
  return sha256HexPortable(`hawerz-state-v1:${key}`).slice(0, 40);
}

export function canonicalVaultId(): string {
  return stateRowIdForKey(envSyncKey());
}

export function clientIp(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]!.trim().slice(0, 64);
  return "unknown";
}

/** Defense-in-depth only — not treated as proof of a browser session. */
export function browserOriginOk(request: Request): boolean {
  const origin = request.headers.get("origin");
  const referer = request.headers.get("referer");
  if (!origin && !referer) return false;

  const reqHost = new URL(request.url).host;
  const check = (raw: string) => {
    try {
      const host = new URL(raw).host;
      if (host === reqHost) return true;
      if (host === "localhost" || host === "127.0.0.1") return true;
      if (host.endsWith(".apps.grok.bot") || host === "apps.grok.bot") return true;
      return false;
    } catch {
      return false;
    }
  };

  if (origin && check(origin)) return true;
  if (referer && check(referer)) return true;
  return false;
}

export function hostAllowedForUrl(url: string, request: Request): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    if (
      u.protocol === "http:" &&
      u.hostname !== "localhost" &&
      u.hostname !== "127.0.0.1"
    ) {
      return false;
    }
    const reqHost = new URL(request.url).host;
    if (u.host === reqHost) return true;
    if (u.hostname === "localhost" || u.hostname === "127.0.0.1") return true;
    if (u.hostname.endsWith(".apps.grok.bot") || u.hostname === "apps.grok.bot") {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

function rateLimitMemory(
  key: string,
  limit: number,
  windowMs: number,
): boolean {
  const now = Date.now();
  const prev = memoryBuckets.get(key) || [];
  const next = prev.filter((t) => now - t < windowMs);
  if (next.length >= limit) {
    memoryBuckets.set(key, next);
    return false;
  }
  next.push(now);
  memoryBuckets.set(key, next);
  return true;
}

/** Global fixed window stored in Postgres when available. */
export async function rateLimitGlobal(
  id: string,
  limit: number,
  windowMs = 60_000,
): Promise<boolean> {
  try {
    const { sql } = await import("./db");
    const rows = await sql<{
      hit_count: number | string;
      window_start: string | Date;
    }>("select hit_count, window_start from api_rate_limits where id = $1", [
      id,
    ]);
    const now = Date.now();
    const row = rows[0];
    if (!row) {
      await sql(
        `insert into api_rate_limits (id, hit_count, window_start)
         values ($1, 1, now())
         on conflict (id) do nothing`,
        [id],
      );
      return true;
    }
    const start =
      row.window_start instanceof Date
        ? row.window_start.getTime()
        : Date.parse(String(row.window_start));
    const count = Number(row.hit_count) || 0;
    if (!Number.isFinite(start) || now - start >= windowMs) {
      await sql(
        `update api_rate_limits
         set hit_count = 1, window_start = now()
         where id = $1`,
        [id],
      );
      return true;
    }
    if (count >= limit) return false;
    await sql(
      `update api_rate_limits set hit_count = hit_count + 1 where id = $1`,
      [id],
    );
    return true;
  } catch {
    return rateLimitMemory(id, limit, windowMs);
  }
}

export function unauthorized(extra?: Record<string, unknown>): Response {
  return Response.json(
    { ok: false, error: "unauthorized", ...extra },
    { status: 401, headers: { "Cache-Control": "no-store" } },
  );
}

export function forbidden(error: string): Response {
  return Response.json(
    { ok: false, error },
    { status: 403, headers: { "Cache-Control": "no-store" } },
  );
}

export function tooMany(): Response {
  return Response.json(
    { ok: false, error: "rate_limited" },
    { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": "60" } },
  );
}

export function misconfigured(): Response {
  return Response.json(
    { ok: false, error: "sync_key_unset" },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}

/**
 * Real credential = HAWERZ_SYNC_KEY. Origin is checked but not trusted alone.
 * Rate limits are global (Postgres) with memory fallback.
 */
export async function gateApi(
  request: Request,
  opts: { bucket: string; limit: number },
): Promise<Response | null> {
  const ip = clientIp(request);
  if (!(await rateLimitGlobal(`preauth:${opts.bucket}:${ip}`, Math.max(opts.limit * 4, 40)))) {
    return tooMany();
  }
  // Soft browser hint — credential check below is authoritative.
  if (!browserOriginOk(request)) {
    return forbidden("forbidden_origin");
  }
  if (!syncKeyConfigured()) {
    return misconfigured();
  }
  if (!syncKeyOk(request)) {
    return unauthorized({ hint: "set_sync_key_in_settings" });
  }
  if (!(await rateLimitGlobal(`${opts.bucket}:${ip}`, opts.limit))) {
    return tooMany();
  }
  if (!(await rateLimitGlobal(`${opts.bucket}:vault`, opts.limit))) {
    return tooMany();
  }
  return null;
}

export function corsHeaders(request: Request): HeadersInit {
  const origin = request.headers.get("origin");
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Headers": `Content-Type, ${SYNC_HEADER}, Authorization`,
    "Access-Control-Allow-Methods": "GET, PUT, POST, OPTIONS",
  };
  if (origin && browserOriginOk(request)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Vary"] = "Origin";
  }
  return headers;
}

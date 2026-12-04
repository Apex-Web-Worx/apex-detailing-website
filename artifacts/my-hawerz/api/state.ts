/**
 * Cloud hours vault — zero static imports (host crashes on ../cursor|../server).
 * Deployment HAWERZ_SYNC_KEY stays server-only (pepper). Browser sends a user
 * vault passphrase in x-hawerz-vault-pass — never the deployment secret.
 */

export const runtime = "nodejs";

const VAULT_HEADER = "x-hawerz-vault-pass";
const MIN_PASS_LEN = 16;
const MAX_STATE_BYTES = 200_000;

type SqlFn = {
  query: (
    text: string,
    params?: unknown[],
  ) => Promise<Record<string, unknown>[]>;
};

let sqlFn: SqlFn | undefined;
let sqlFailed = false;
const mem = new Map<
  string,
  { payload: Record<string, unknown>; version: number; updatedAt: string }
>();
const memPassHash = new Map<string, string>();
const memRate = new Map<string, number[]>();

function env(name: string): string {
  try {
    const g = globalThis as {
      process?: { env?: Record<string, string | undefined> };
    };
    return String(g.process?.env?.[name] || "").trim();
  } catch {
    return "";
  }
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function sha256Hex(message: string): string {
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

function pepper(): string {
  return env("HAWERZ_SYNC_KEY");
}

function pepperOk(): boolean {
  const p = pepper();
  if (p.length < 16) return false;
  if (/^(.)\1+$/.test(p)) return false;
  return true;
}

/** One vault per deployment — id from server pepper only (never from the browser). */
function vaultId(): string {
  return sha256Hex(`hawerz-vault-v2:${pepper()}`).slice(0, 40);
}

function readVaultPass(request: Request): string {
  return request.headers.get(VAULT_HEADER)?.trim() || "";
}

function passStrong(pass: string): boolean {
  if (pass.length < MIN_PASS_LEN) return false;
  if (/^(.)\1+$/.test(pass)) return false;
  const classes =
    (/[a-z]/.test(pass) ? 1 : 0) +
    (/[A-Z]/.test(pass) ? 1 : 0) +
    (/\d/.test(pass) ? 1 : 0) +
    (/[^A-Za-z0-9]/.test(pass) ? 1 : 0);
  return classes >= 2;
}

/** Hash user passphrase with server pepper — pepper never leaves the server. */
function passHash(pass: string): string {
  return sha256Hex(`hawerz-pass-v1:${pepper()}:${pass}`);
}

function clientIp(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]!.trim().slice(0, 64);
  return "unknown";
}

function originOk(request: Request): boolean {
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

function rateMem(key: string, limit: number, windowMs = 60_000): boolean {
  const now = Date.now();
  const prev = memRate.get(key) || [];
  const next = prev.filter((t) => now - t < windowMs);
  if (next.length >= limit) {
    memRate.set(key, next);
    return false;
  }
  next.push(now);
  memRate.set(key, next);
  return true;
}

async function getSql(): Promise<SqlFn | null> {
  const databaseUrl = env("DATABASE_URL");
  if (!databaseUrl || sqlFailed) return null;
  if (sqlFn) return sqlFn;
  try {
    const mod = await import("@neondatabase/serverless");
    const client = mod.neon(databaseUrl);
    sqlFn = {
      query: async (text, params = []) =>
        (await client.query(text, params)) as Record<string, unknown>[],
    };
    return sqlFn;
  } catch {
    sqlFailed = true;
    return null;
  }
}

async function sql(
  text: string,
  params: unknown[] = [],
): Promise<Record<string, unknown>[] | null> {
  const client = await getSql();
  if (!client) return null;
  return client.query(text, params);
}

async function ensureSchema(): Promise<boolean> {
  const ok = await sql(`create table if not exists app_state (
    id text primary key,
    payload jsonb not null,
    version bigint not null default 1,
    updated_at timestamptz not null default now()
  )`);
  if (ok === null) return false;
  await sql(`create table if not exists api_rate_limits (
    id text primary key,
    hit_count integer not null default 0,
    window_start timestamptz not null default now()
  )`);
  await sql(`create table if not exists vault_owner (
    vault_id text primary key,
    owner_sub text not null,
    updated_at timestamptz not null default now()
  )`);
  return true;
}

async function rateLimitGlobal(
  id: string,
  limit: number,
  windowMs = 60_000,
): Promise<boolean> {
  const ready = await ensureSchema();
  if (!ready) return rateMem(id, limit, windowMs);
  const rows = await sql(
    "select hit_count, window_start from api_rate_limits where id = $1",
    [id],
  );
  if (!rows) return rateMem(id, limit, windowMs);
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
      `update api_rate_limits set hit_count = 1, window_start = now() where id = $1`,
      [id],
    );
    return true;
  }
  if (count >= limit) return false;
  await sql(`update api_rate_limits set hit_count = hit_count + 1 where id = $1`, [
    id,
  ]);
  return true;
}

function cors(request: Request): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Cache-Control": "private, no-store",
    "Access-Control-Allow-Headers": `Content-Type, ${VAULT_HEADER}`,
    "Access-Control-Allow-Methods": "GET, PUT, POST, OPTIONS",
  };
  const origin = request.headers.get("origin");
  if (origin && originOk(request)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Vary"] = "Origin";
  }
  return headers;
}

function json(
  request: Request,
  status: number,
  body: Record<string, unknown>,
): Response {
  return Response.json(body, { status, headers: cors(request) });
}

/**
 * Unlock the single deployment vault with a user passphrase.
 * owner_sub stores the passphrase hash (peppered). Never stores the
 * deployment HAWERZ_SYNC_KEY or accepts it from the client.
 */
async function unlockVault(
  request: Request,
): Promise<Response | null> {
  const pass = readVaultPass(request);
  if (!passStrong(pass)) {
    return json(request, 401, {
      ok: false,
      error: "unauthorized",
      hint: "set_cloud_passphrase_16plus",
    });
  }
  const id = vaultId();
  const hash = passHash(pass);
  const ready = await ensureSchema();
  if (!ready) {
    const existing = memPassHash.get(id);
    if (!existing) {
      memPassHash.set(id, hash);
      return null;
    }
    if (!safeEqual(existing, hash)) {
      return json(request, 401, { ok: false, error: "unauthorized" });
    }
    return null;
  }
  const rows = await sql(
    "select owner_sub from vault_owner where vault_id = $1",
    [id],
  );
  const stored = rows?.[0]?.owner_sub ? String(rows[0].owner_sub) : "";
  if (!stored) {
    await sql(
      `insert into vault_owner (vault_id, owner_sub, updated_at)
       values ($1, $2, now())
       on conflict (vault_id) do nothing`,
      [id, hash],
    );
    const again = await sql(
      "select owner_sub from vault_owner where vault_id = $1",
      [id],
    );
    const claimed = again?.[0]?.owner_sub ? String(again[0].owner_sub) : "";
    if (claimed && !safeEqual(claimed, hash)) {
      return json(request, 401, { ok: false, error: "unauthorized" });
    }
    memPassHash.set(id, hash);
    return null;
  }
  // Migrate legacy non-hash owners (old identity / sync-key-owner) by reclaiming
  // only when hash length matches sha256 hex (64 chars).
  if (stored.length !== 64) {
    await sql(
      `update vault_owner set owner_sub = $2, updated_at = now() where vault_id = $1`,
      [id, hash],
    );
    memPassHash.set(id, hash);
    return null;
  }
  if (!safeEqual(stored, hash)) {
    return json(request, 401, { ok: false, error: "unauthorized" });
  }
  memPassHash.set(id, hash);
  return null;
}

async function gate(
  request: Request,
  bucket: string,
  limit: number,
): Promise<Response | null> {
  const ip = clientIp(request);
  if (!(await rateLimitGlobal(`pre:${bucket}:${ip}`, Math.max(limit * 4, 40)))) {
    return json(request, 429, { ok: false, error: "rate_limited" });
  }
  if (!originOk(request)) {
    return json(request, 403, { ok: false, error: "forbidden_origin" });
  }
  if (!pepperOk()) {
    return json(request, 503, {
      ok: false,
      error: "server_pepper_unset",
      hint: "set_HAWERZ_SYNC_KEY_server_only",
    });
  }
  // Reject legacy clients that still send the deployment secret header.
  if (request.headers.get("x-hawerz-sync-key")) {
    return json(request, 400, {
      ok: false,
      error: "legacy_sync_key_rejected",
      hint: "use_cloud_passphrase_not_deployment_secret",
    });
  }
  const unlocked = await unlockVault(request);
  if (unlocked) return unlocked;
  if (!(await rateLimitGlobal(`${bucket}:${ip}`, limit))) {
    return json(request, 429, { ok: false, error: "rate_limited" });
  }
  if (!(await rateLimitGlobal(`${bucket}:vault`, limit))) {
    return json(request, 429, { ok: false, error: "rate_limited" });
  }
  return null;
}

function scrub(state: Record<string, unknown>): Record<string, unknown> {
  const settings =
    state.settings && typeof state.settings === "object"
      ? { ...(state.settings as Record<string, unknown>) }
      : {};
  delete settings.telegramBotToken;
  delete settings.cloudSyncKey;
  return { ...state, settings };
}

function destinySeed(): Record<string, unknown> {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const start = new Date(now);
  start.setHours(9, 0, 0, 0);
  return {
    settings: {
      workplace: {
        name: "Tony",
        address: "",
        lat: 37.0742,
        lng: -93.2941,
        radiusMeters: 120,
        timeZone: "",
      },
      geoTrackingEnabled: true,
      autoAddToCalendar: true,
      autoDownloadIcs: false,
      autoStopMaxHours: 12,
      autoStopAtEndOfDay: true,
      hourAlertThresholds: [10, 14],
      browserNotifications: true,
      telegramAlertsEnabled: true,
      telegramBotToken: "",
      telegramChatId: "",
      cloudSyncKey: "",
    },
    events: [
      {
        id: "ev_destiny",
        name: "date with Destiny",
        workplaceName: "Destiny",
        workplaceAddress: null,
        workplaceLat: null,
        workplaceLng: null,
        workplaceTimeZone: null,
        workplaceRadiusMeters: null,
        days: [
          {
            id: "day_destiny_1",
            name: "Day 1",
            calendarDate: `${y}-${m}-${d}`,
            startedAt: start.toISOString(),
            endedAt: null,
            source: "manual",
            alertedHours: [],
            alertNonce: null,
          },
        ],
        rangeStart: `${y}-${m}-${d}`,
        rangeEnd: `${y}-${m}-${d}`,
        activeDayId: "day_destiny_1",
      },
    ],
    activeEventId: "ev_destiny",
    activeDayId: "day_destiny_1",
  };
}

async function readRow(
  id: string,
): Promise<{
  payload: Record<string, unknown>;
  version: number;
  updatedAt: string;
} | null> {
  const ready = await ensureSchema();
  if (!ready) return mem.get(id) || null;
  const rows = await sql(
    "select payload, version, updated_at from app_state where id = $1",
    [id],
  );
  if (!rows) return mem.get(id) || null;
  const row = rows[0];
  if (!row) return null;
  const payload =
    typeof row.payload === "string"
      ? (JSON.parse(row.payload) as Record<string, unknown>)
      : (row.payload as Record<string, unknown>);
  return {
    payload: scrub(payload),
    version: Number(row.version) || 1,
    updatedAt:
      row.updated_at instanceof Date
        ? row.updated_at.toISOString()
        : String(row.updated_at),
  };
}

async function writeRow(
  id: string,
  payload: Record<string, unknown>,
  version: number,
): Promise<string> {
  const updatedAt = new Date().toISOString();
  const scrubbed = scrub(payload);
  const ready = await ensureSchema();
  if (!ready) {
    mem.clear();
    mem.set(id, { payload: scrubbed, version, updatedAt });
    return updatedAt;
  }
  const countRows = await sql("select count(*)::text as n from app_state");
  const count = Number(countRows?.[0]?.n || 0);
  const existing = await readRow(id);
  if (!existing && count >= 1) throw new Error("vault_cap");
  if (!existing) {
    await sql(
      `insert into app_state (id, payload, version, updated_at)
       values ($1, $2::jsonb, $3, now())
       on conflict (id) do update
         set payload = excluded.payload,
             version = excluded.version,
             updated_at = now()`,
      [id, JSON.stringify(scrubbed), version],
    );
  } else {
    await sql(
      `update app_state
       set payload = $2::jsonb, version = $3, updated_at = now()
       where id = $1`,
      [id, JSON.stringify(scrubbed), version],
    );
  }
  mem.set(id, { payload: scrubbed, version, updatedAt });
  return updatedAt;
}

async function ensureSeeded(id: string) {
  const existing = await readRow(id);
  if (existing) {
    const events = existing.payload.events;
    if (Array.isArray(events) && events.length > 0) return existing;
  }
  const seed = scrub(destinySeed());
  await writeRow(id, seed, existing ? existing.version + 1 : 1);
  return (await readRow(id))!;
}

export async function OPTIONS(request: Request): Promise<Response> {
  return new Response(null, { status: 204, headers: cors(request) });
}

export async function GET(request: Request): Promise<Response> {
  try {
    const denied = await gate(request, "state-get", 60);
    if (denied) return denied;
    const row = await ensureSeeded(vaultId());
    return json(request, 200, {
      ok: true,
      version: row.version,
      updatedAt: row.updatedAt,
      state: scrub(row.payload),
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "";
    if (msg === "vault_cap") {
      return json(request, 403, { ok: false, error: "vault_cap" });
    }
    return json(request, 500, { ok: false, error: "read_failed" });
  }
}

export async function PUT(request: Request): Promise<Response> {
  try {
    const denied = await gate(request, "state-put", 40);
    if (denied) return denied;

    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > MAX_STATE_BYTES) {
      return json(request, 413, { ok: false, error: "payload_too_large" });
    }
    const rawText = await request.text();
    if (rawText.length > MAX_STATE_BYTES) {
      return json(request, 413, { ok: false, error: "payload_too_large" });
    }
    let body: { state?: Record<string, unknown>; version?: number };
    try {
      body = JSON.parse(rawText) as typeof body;
    } catch {
      return json(request, 400, { ok: false, error: "invalid_json" });
    }
    if (!body.state || typeof body.state !== "object") {
      return json(request, 400, { ok: false, error: "missing_state" });
    }

    const id = vaultId();
    const current = await ensureSeeded(id);
    const clientVersion =
      typeof body.version === "number" && Number.isFinite(body.version)
        ? body.version
        : 0;
    const nextVersion = Math.max(current.version, clientVersion) + 1;
    const updatedAt = await writeRow(id, body.state, nextVersion);
    return json(request, 200, {
      ok: true,
      version: nextVersion,
      updatedAt,
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "";
    if (msg === "vault_cap") {
      return json(request, 403, { ok: false, error: "vault_cap" });
    }
    return json(request, 500, { ok: false, error: "write_failed" });
  }
}

/**
 * Cloud hours vault. Auth = Cursor identity (requireIdentity) only.
 * HAWERZ_SYNC_KEY is a server-only pepper for vault ids — never accepted from clients.
 * Zero static imports from ../cursor|../server (static parent imports crash the host).
 */

import { mergeSettingsByAt } from "./settingsMerge.js";

export const runtime = "nodejs";

const MAX_STATE_BYTES = 200_000;

type SqlFn = {
  query: (
    text: string,
    params?: unknown[],
  ) => Promise<Record<string, unknown>[]>;
};

type Viewer = { sub: string; stage?: string };

let sqlFn: SqlFn | undefined;
let sqlFailed = false;
const mem = new Map<
  string,
  { payload: Record<string, unknown>; version: number; updatedAt: string }
>();
const memOwners = new Map<string, string>();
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

/** Per signed-in viewer vault; pepper is server-only. */
function syncPepper(): string | null {
  const pepper = env("HAWERZ_SYNC_KEY");
  if (pepper.length > 0) return pepper;
  // Local vite without secrets may use a fixed pepper; production must set one.
  if (!hasDatabase()) return "hawerz-local-dev-pepper";
  return null;
}

function vaultIdFor(sub: string): string {
  const pepper = syncPepper();
  if (!pepper) throw new Error("server_pepper_unset");
  return sha256Hex(`hawerz-vault-v3:${pepper}:${sub}`).slice(0, 40);
}

function clientIp(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]!.trim().slice(0, 64);
  return "unknown";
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

function hasDatabase(): boolean {
  return Boolean(env("DATABASE_URL"));
}

/** Local vite only. Never use process memory when DATABASE_URL is set —
 * that would make phone and desktop talk to different empty stores. */
function allowMemoryFallback(): boolean {
  return !hasDatabase();
}

async function getSql(): Promise<SqlFn | null> {
  const databaseUrl = env("DATABASE_URL");
  if (!databaseUrl) return null;
  if (sqlFn) return sqlFn;
  try {
    const mod = await import("@neondatabase/serverless");
    const client = mod.neon(databaseUrl);
    sqlFn = {
      query: async (text, params = []) => {
        const result = await client.query(text, params);
        if (Array.isArray(result)) {
          return result as Record<string, unknown>[];
        }
        const rows = (result as { rows?: Record<string, unknown>[] })?.rows;
        return Array.isArray(rows) ? rows : [];
      },
    };
    sqlFailed = false;
    return sqlFn;
  } catch {
    sqlFn = undefined;
    return null;
  }
}

async function sql(
  text: string,
  params: unknown[] = [],
): Promise<Record<string, unknown>[] | null> {
  try {
    const client = await getSql();
    if (!client) return null;
    return await client.query(text, params);
  } catch {
    // Drop cached client so the next request retries the DB.
    sqlFn = undefined;
    return null;
  }
}

async function ensureSchema(): Promise<boolean> {
  if (!hasDatabase()) return allowMemoryFallback();
  const ok = await sql(`create table if not exists app_state (
    id text primary key,
    payload jsonb not null,
    version bigint not null default 1,
    updated_at timestamptz not null default now()
  )`);
  if (ok === null) return false;
  const rates = await sql(`create table if not exists api_rate_limits (
    id text primary key,
    hit_count integer not null default 0,
    window_start timestamptz not null default now()
  )`);
  if (rates === null) return false;
  const owners = await sql(`create table if not exists vault_owner (
    vault_id text primary key,
    owner_sub text not null,
    updated_at timestamptz not null default now()
  )`);
  if (owners === null) return false;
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
  return {
    "Content-Type": "application/json",
    "Cache-Control": "private, no-store",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET, PUT, POST, OPTIONS",
    Vary: "Origin",
  };
}

function json(
  request: Request,
  status: number,
  body: Record<string, unknown>,
): Response {
  return Response.json(body, { status, headers: cors(request) });
}

/** Dynamic import so a missing identity module fails per-request, not at cold start. */
async function requireViewer(
  request: Request,
): Promise<Viewer | Response> {
  try {
    const mod = await import("../cursor/identity.js");
    const result = await mod.requireIdentity(request);
    if (result instanceof Response) {
      return json(request, 401, {
        ok: false,
        error: "identity_required",
        hint: "publish_private_or_team",
      });
    }
    if (!result?.sub || typeof result.sub !== "string") {
      return json(request, 401, { ok: false, error: "identity_required" });
    }
    if (result.stage === "preview") {
      return json(request, 403, { ok: false, error: "preview_blocked" });
    }
    return { sub: result.sub, stage: result.stage };
  } catch {
    return json(request, 503, {
      ok: false,
      error: "identity_unavailable",
      hint: "publish_private_or_team",
    });
  }
}

/**
 * Bind vault to Cursor identity.sub. Never claim from a passphrase.
 * No legacy overwrite of existing owners.
 */
async function assertOwner(sub: string): Promise<Response | null> {
  const id = vaultIdFor(sub);
  const ready = await ensureSchema();
  if (!ready) {
    if (!allowMemoryFallback()) {
      return Response.json(
        { ok: false, error: "storage_unavailable" },
        { status: 503, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    const existing = memOwners.get(id);
    if (!existing) {
      memOwners.set(id, sub);
      return null;
    }
    if (existing !== sub) {
      return Response.json(
        { ok: false, error: "wrong_owner" },
        { status: 403, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    return null;
  }
  if (!hasDatabase()) {
    const existing = memOwners.get(id);
    if (!existing) memOwners.set(id, sub);
    else if (existing !== sub) {
      return Response.json(
        { ok: false, error: "wrong_owner" },
        { status: 403, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    return null;
  }
  const rows = await sql(
    "select owner_sub from vault_owner where vault_id = $1",
    [id],
  );
  if (!rows) {
    return Response.json(
      { ok: false, error: "storage_unavailable" },
      { status: 503, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  const owner = rows?.[0]?.owner_sub ? String(rows[0].owner_sub) : "";
  if (!owner) {
    await sql(
      `insert into vault_owner (vault_id, owner_sub, updated_at)
       values ($1, $2, now())
       on conflict (vault_id) do nothing`,
      [id, sub],
    );
    const again = await sql(
      "select owner_sub from vault_owner where vault_id = $1",
      [id],
    );
    const claimed = again?.[0]?.owner_sub ? String(again[0].owner_sub) : "";
    if (claimed && claimed !== sub) {
      return Response.json(
        { ok: false, error: "wrong_owner" },
        { status: 403, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    memOwners.set(id, sub);
    return null;
  }
  if (owner !== sub) {
    return Response.json(
      { ok: false, error: "wrong_owner" },
      { status: 403, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  memOwners.set(id, sub);
  return null;
}

async function gate(
  request: Request,
  bucket: string,
  limit: number,
): Promise<Response | Viewer> {
  const ip = clientIp(request);
  if (!(await rateLimitGlobal(`pre:${bucket}:${ip}`, Math.max(limit * 4, 40)))) {
    return json(request, 429, { ok: false, error: "rate_limited" });
  }
  // Reject any client-supplied deployment or vault secrets — identity only.
  if (
    request.headers.get("x-hawerz-sync-key") ||
    request.headers.get("x-hawerz-vault-pass")
  ) {
    return json(request, 400, {
      ok: false,
      error: "client_secrets_rejected",
      hint: "use_cursor_sign_in",
    });
  }
  if (!syncPepper()) {
    return json(request, 503, {
      ok: false,
      error: "server_pepper_unset",
      hint: "set_HAWERZ_SYNC_KEY",
    });
  }
  if (hasDatabase()) {
    const ready = await ensureSchema();
    if (!ready) {
      return json(request, 503, {
        ok: false,
        error: "storage_unavailable",
        hint: "database_unreachable",
      });
    }
  }
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;
  if (!(await rateLimitGlobal(`${bucket}:${ip}`, limit))) {
    return json(request, 429, { ok: false, error: "rate_limited" });
  }
  if (!(await rateLimitGlobal(`${bucket}:sub:${viewer.sub}`, limit))) {
    return json(request, 429, { ok: false, error: "rate_limited" });
  }
  return viewer;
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


function pickProjectManagementDeletedAt(a: unknown, b: unknown): string | null {
  const as = typeof a === "string" && a ? a : null;
  const bs = typeof b === "string" && b ? b : null;
  if (as && bs) return Date.parse(as) >= Date.parse(bs) ? as : bs;
  return as || bs;
}

function mergeDeletedEventIds(
  a: unknown,
  b: unknown,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const src of [a, b]) {
    if (!src || typeof src !== "object" || Array.isArray(src)) continue;
    for (const [id, at] of Object.entries(src as Record<string, unknown>)) {
      if (!id || id === "ev_destiny") continue;
      const stamp =
        typeof at === "string" && at ? at : new Date(0).toISOString();
      const prev = out[id];
      if (!prev || Date.parse(stamp) >= Date.parse(prev)) out[id] = stamp;
    }
  }
  return Object.fromEntries(
    Object.entries(out)
      .sort((x, y) => Date.parse(y[1]) - Date.parse(x[1]))
      .slice(0, 200),
  );
}

/** Prefer real clock fields — null/empty from a lagging device must not wipe hours. */
function pickDayField(
  a: unknown,
  b: unknown,
): unknown {
  if (a == null || a === "") return b ?? a;
  if (b == null || b === "") return a;
  return b;
}

function labelsMsRaw(day: Record<string, unknown>): number {
  const ms = Date.parse(
    typeof day.labelsAt === "string" ? day.labelsAt : "",
  );
  return Number.isFinite(ms) ? ms : 0;
}

const BILLING_CHOICES = ["onsite-x", "onsite-t", "virtual"] as const;

function normalizeChoicesRaw(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (item === "virtual" || item === "onsite-x" || item === "onsite-t") {
      seen.add(item);
    }
  }
  return BILLING_CHOICES.filter((id) => seen.has(id));
}

function normalizeExtraClocksRaw(
  raw: unknown,
): Array<{ choice: string; startedAt: string | null; endedAt: string | null }> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{
    choice: string;
    startedAt: string | null;
    endedAt: string | null;
  }> = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const choice = typeof row.choice === "string" ? row.choice : "";
    if (
      (choice !== "virtual" && choice !== "onsite-x" && choice !== "onsite-t") ||
      seen.has(choice)
    ) {
      continue;
    }
    seen.add(choice);
    out.push({
      choice,
      startedAt: typeof row.startedAt === "string" ? row.startedAt : null,
      endedAt: typeof row.endedAt === "string" ? row.endedAt : null,
    });
  }
  return out;
}

function pickChoicesRaw(
  preferred: unknown,
  fallback: unknown,
  winnerDefined: boolean,
): string[] | null {
  if (winnerDefined) {
    const next = normalizeChoicesRaw(preferred);
    return next.length > 1 ? next : null;
  }
  const first = normalizeChoicesRaw(preferred);
  if (first.length > 1) return first;
  const second = normalizeChoicesRaw(fallback);
  if (second.length > 1) return second;
  return first.length > 0 ? first : second.length > 0 ? second : null;
}

function pickExtraClocksRaw(
  preferred: unknown,
  fallback: unknown,
  winnerDefined: boolean,
): Array<{ choice: string; startedAt: string | null; endedAt: string | null }> | null {
  if (winnerDefined) {
    const next = normalizeExtraClocksRaw(preferred);
    return next.length > 0 ? next : null;
  }
  const first = normalizeExtraClocksRaw(preferred);
  const second = normalizeExtraClocksRaw(fallback);
  if (first.length === 0) return second.length > 0 ? second : null;
  if (second.length === 0) return first;
  const byChoice = new Map(second.map((row) => [row.choice, row]));
  for (const row of first) {
    const prev = byChoice.get(row.choice);
    byChoice.set(row.choice, {
      choice: row.choice,
      startedAt: row.startedAt || prev?.startedAt || null,
      endedAt: row.endedAt || prev?.endedAt || null,
    });
  }
  return [...byChoice.values()];
}

/**
 * Name + day tags follow newer labelsAt (not clock richness). Keep in sync
 * with src/lib/mergeState.ts pickDayLabels.
 */
function pickDayLabelsRaw(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
): Record<string, unknown> {
  const am = labelsMsRaw(a);
  const bm = labelsMsRaw(b);
  const from = (src: Record<string, unknown>, fallbackName: unknown) => ({
    name:
      (typeof src.name === "string" && src.name.trim()) ||
      (typeof fallbackName === "string" && fallbackName) ||
      "Day",
    flyIn: Boolean(src.flyIn),
    flyOut: Boolean(src.flyOut),
    show: Boolean(src.show),
    prep: Boolean(src.prep),
    loadOut: Boolean(src.loadOut),
    labelsAt: typeof src.labelsAt === "string" ? src.labelsAt : null,
    workType:
      src.workType === "virtual" || src.workType === "onsite"
        ? src.workType
        : null,
    payer: src.payer === "acolad" || src.payer === "tony" ? src.payer : null,
    billingChoices: pickChoicesRaw(
      src.billingChoices,
      (src === a ? b : a).billingChoices,
      src.billingChoices !== undefined,
    ),
    extraClocks: pickExtraClocksRaw(
      src.extraClocks,
      (src === a ? b : a).extraClocks,
      src.extraClocks !== undefined,
    ),
  });
  if (am > bm) return from(a, b.name);
  if (bm > am) return from(b, a.name);
  if (am > 0) return from(a, b.name);
  const aName = typeof a.name === "string" ? a.name.trim() : "";
  const bName = typeof b.name === "string" ? b.name.trim() : "";
  let name = aName || bName || "Day";
  if (aName && bName && aName !== bName) {
    const aDefault = /^Day\s+\d+/i.test(aName);
    const bDefault = /^Day\s+\d+/i.test(bName);
    if (aDefault && !bDefault) name = bName;
    else if (!aDefault && bDefault) name = aName;
    else if (bName.length !== aName.length) {
      name = bName.length > aName.length ? bName : aName;
    } else {
      name = bName;
    }
  }
  return {
    name,
    flyIn: Boolean(a.flyIn) || Boolean(b.flyIn),
    flyOut: Boolean(a.flyOut) || Boolean(b.flyOut),
    show: Boolean(a.show) || Boolean(b.show),
    prep: Boolean(a.prep) || Boolean(b.prep),
    loadOut: Boolean(a.loadOut) || Boolean(b.loadOut),
    labelsAt: null,
    workType:
      a.workType === "virtual" || a.workType === "onsite"
        ? a.workType
        : b.workType === "virtual" || b.workType === "onsite"
          ? b.workType
          : null,
    payer:
      a.payer === "acolad" || a.payer === "tony"
        ? a.payer
        : b.payer === "acolad" || b.payer === "tony"
          ? b.payer
          : null,
    billingChoices: pickChoicesRaw(a.billingChoices, b.billingChoices, false),
    extraClocks: pickExtraClocksRaw(a.extraClocks, b.extraClocks, false),
  };
}

function withDayLabelsRaw(
  base: Record<string, unknown>,
  other: Record<string, unknown>,
): Record<string, unknown> {
  return { ...base, ...pickDayLabelsRaw(base, other) };
}

function dayPhaseRaw(
  day: Record<string, unknown>,
): "ready" | "running" | "finished" {
  if (!day.startedAt) return "ready";
  if (!day.endedAt) return "running";
  return "finished";
}

/** Only explicit Clock out (manual) may stop a live timer across devices. */
function isAuthoritativeStop(day: Record<string, unknown>): boolean {
  const source = typeof day.source === "string" ? day.source : "";
  return dayPhaseRaw(day) === "finished" && source === "manual";
}

function dayRichness(day: Record<string, unknown>): number {
  let score = 0;
  if (typeof day.startedAt === "string" && day.startedAt) score += 2;
  if (typeof day.endedAt === "string" && day.endedAt) score += 2;
  // Live must outrank finished so a phone timer is not hidden by a stale DONE.
  if (day.startedAt && !day.endedAt) score += 10;
  if (day.startedAt && day.endedAt) score += 4;
  const alerts = Array.isArray(day.alertedHours) ? day.alertedHours.length : 0;
  score += alerts * 0.1;
  return score;
}

function preferUserClearRaw(
  cleared: Record<string, unknown>,
  other: Record<string, unknown>,
): Record<string, unknown> | null {
  if (typeof cleared.resetAt !== "string" || !cleared.resetAt) return null;
  if (dayPhaseRaw(cleared) !== "ready") return null;
  if (dayPhaseRaw(other) !== "finished") return null;
  const resetMs = Date.parse(cleared.resetAt);
  if (!Number.isFinite(resetMs)) return null;
  const otherMs = Math.max(
    Date.parse(typeof other.endedAt === "string" ? other.endedAt : "") || 0,
    Date.parse(typeof other.startedAt === "string" ? other.startedAt : "") || 0,
  );
  if (resetMs + 1000 < otherMs) return null;
  return withDayLabelsRaw(
    {
      ...cleared,
      startedAt: null,
      endedAt: null,
      scheduledStartAt: null,
      scheduledEndAt: null,
      calendarSyncedAt: null,
      resetAt: cleared.resetAt,
      alertedHours: [],
    },
    other,
  );
}

/** Finished day already on calendar — do not revive the same clock-in. */
function isCalendarLockedStop(day: Record<string, unknown>): boolean {
  return (
    dayPhaseRaw(day) === "finished" &&
    typeof day.endedAt === "string" &&
    Boolean(day.endedAt) &&
    typeof day.calendarSyncedAt === "string" &&
    Boolean(day.calendarSyncedAt)
  );
}

function applySameStartStopRaw(
  live: Record<string, unknown>,
  stopped: Record<string, unknown>,
): Record<string, unknown> {
  return withDayLabelsRaw(
    {
      ...live,
      ...stopped,
      startedAt: live.startedAt || stopped.startedAt,
      endedAt: stopped.endedAt,
      calendarSyncedAt:
        pickDayField(stopped.calendarSyncedAt, live.calendarSyncedAt),
      source: isAuthoritativeStop(stopped)
        ? "manual"
        : stopped.source || "manual",
      holdOpen: false,
    },
    live,
  );
}

/**
 * Same clock-in finished twice (vault vs phone reopen). Explicit Edit
 * (`picked`) wins so Save sticks even before a calendar rewrite; otherwise
 * keep the *earlier* clock-out so a revived 18h stop cannot overwrite a
 * 16h30 calendar day.
 */
function preferFinishedSameStartRaw(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
): Record<string, unknown> {
  const aSync = Date.parse(String(a.calendarSyncedAt || "")) || 0;
  const bSync = Date.parse(String(b.calendarSyncedAt || "")) || 0;
  const aPicked = a.source === "picked";
  const bPicked = b.source === "picked";
  if (aPicked && !bPicked) return a;
  if (bPicked && !aPicked) return b;
  if (aPicked && bPicked && aSync !== bSync) return aSync > bSync ? a : b;

  const aEnd = Date.parse(String(a.endedAt || "")) || 0;
  const bEnd = Date.parse(String(b.endedAt || "")) || 0;
  if (aEnd !== bEnd) return aEnd > 0 && (bEnd === 0 || aEnd < bEnd) ? a : b;

  if (aSync !== bSync) return aSync > bSync ? a : b;
  return isAuthoritativeStop(a) && !isAuthoritativeStop(b) ? a : b;
}

function mergeDayRecords(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
): Record<string, unknown> {
  const aPhase = dayPhaseRaw(a);
  const bPhase = dayPhaseRaw(b);
  const sameStart =
    typeof a.startedAt === "string" &&
    a.startedAt &&
    a.startedAt === b.startedAt;

  const clearA = preferUserClearRaw(a, b);
  if (clearA) return clearA;
  const clearB = preferUserClearRaw(b, a);
  if (clearB) return clearB;

  // Live beats finished unless same clock-in was explicitly Clocked out
  // or already written to calendar (phone reopen must not clear that end).
  if (aPhase === "running" && bPhase === "finished") {
    if (sameStart && isAuthoritativeStop(b)) {
      return applySameStartStopRaw(a, b);
    }
    if (sameStart && isCalendarLockedStop(b)) {
      return applySameStartStopRaw(a, b);
    }
    return withDayLabelsRaw({ ...a, endedAt: null }, b);
  }
  if (bPhase === "running" && aPhase === "finished") {
    if (sameStart && isAuthoritativeStop(a)) {
      return applySameStartStopRaw(b, a);
    }
    if (sameStart && isCalendarLockedStop(a)) {
      return applySameStartStopRaw(b, a);
    }
    return withDayLabelsRaw({ ...b, endedAt: null }, a);
  }

  if (aPhase === "finished" && bPhase === "finished") {
    const aPicked = a.source === "picked";
    const bPicked = b.source === "picked";
    if (!sameStart && aPicked !== bPicked) {
      const chosen = aPicked ? a : b;
      const other = chosen === a ? b : a;
      return withDayLabelsRaw(
        {
          ...other,
          ...chosen,
          startedAt: chosen.startedAt,
          endedAt: chosen.endedAt,
          calendarSyncedAt: pickDayField(
            chosen.calendarSyncedAt,
            other.calendarSyncedAt,
          ),
          source: chosen.source || other.source || "manual",
        },
        other,
      );
    }
    if (!sameStart && aPicked && bPicked) {
      const aSync = Date.parse(String(a.calendarSyncedAt || "")) || 0;
      const bSync = Date.parse(String(b.calendarSyncedAt || "")) || 0;
      if (aSync !== bSync) {
        const chosen = aSync > bSync ? a : b;
        const other = chosen === a ? b : a;
        return withDayLabelsRaw(
          {
            ...other,
            ...chosen,
            startedAt: chosen.startedAt,
            endedAt: chosen.endedAt,
            calendarSyncedAt: pickDayField(
              chosen.calendarSyncedAt,
              other.calendarSyncedAt,
            ),
            source: chosen.source || other.source || "manual",
          },
          other,
        );
      }
    }
  }

  if (aPhase === "finished" && bPhase === "finished" && sameStart) {
    const chosen = preferFinishedSameStartRaw(a, b);
    const other = chosen === a ? b : a;
    return withDayLabelsRaw(
      {
        ...other,
        ...chosen,
        startedAt: chosen.startedAt,
        endedAt: chosen.endedAt,
        calendarSyncedAt: pickDayField(
          chosen.calendarSyncedAt,
          other.calendarSyncedAt,
        ),
        source: chosen.source || other.source || "manual",
        alertedHours: [
          ...new Set([
            ...(Array.isArray(other.alertedHours) ? other.alertedHours : []),
            ...(Array.isArray(chosen.alertedHours) ? chosen.alertedHours : []),
          ]),
        ],
      },
      other,
    );
  }

  const richer = dayRichness(b) >= dayRichness(a) ? b : a;
  const leaner = richer === b ? a : b;
  const richerPhase = dayPhaseRaw(richer);
  const endedAt =
    richerPhase === "running"
      ? null
      : pickDayField(a.endedAt, b.endedAt);
  return withDayLabelsRaw(
    {
      ...leaner,
      ...richer,
      startedAt: pickDayField(a.startedAt, b.startedAt),
      // Running wins: never inherit an end time onto a live day.
      endedAt,
      scheduledStartAt: pickDayField(a.scheduledStartAt, b.scheduledStartAt),
      scheduledEndAt: pickDayField(a.scheduledEndAt, b.scheduledEndAt),
      calendarDate: pickDayField(a.calendarDate, b.calendarDate),
      calendarSyncedAt: pickDayField(a.calendarSyncedAt, b.calendarSyncedAt),
      alertNonce: pickDayField(a.alertNonce, b.alertNonce),
      resetAt: pickDayField(a.resetAt, b.resetAt),
      holdOpen:
        !endedAt && (Boolean(a.holdOpen) || Boolean(b.holdOpen)),
      alertedHours: [
        ...new Set([
          ...(Array.isArray(a.alertedHours) ? a.alertedHours : []),
          ...(Array.isArray(b.alertedHours) ? b.alertedHours : []),
        ]),
      ],
      source: richer.source || leaner.source || "manual",
    },
    leaner,
  );
}

/**
 * Merge for server writes:
 * - deletedEventIds tombstones always win (intentional deletes stick).
 * - Always union events/days — never drop hours just because one device
 *   sent empty/null clocks (that was wiping Destiny hours on publish/sync).
 * - Within a day id, keep the richer clock (startedAt/endedAt never lose to null).
 */
function pickEventTypesRaw(
  prev: Record<string, unknown>,
  ev: Record<string, unknown>,
): { eventTypes: string[] | null; eventTypesAt: string | null } {
  const prevMs = Date.parse(
    typeof prev.eventTypesAt === "string" ? prev.eventTypesAt : "",
  );
  const nextMs = Date.parse(
    typeof ev.eventTypesAt === "string" ? ev.eventTypesAt : "",
  );
  const prevStamp = Number.isFinite(prevMs) ? prevMs : 0;
  const nextStamp = Number.isFinite(nextMs) ? nextMs : 0;
  const src = nextStamp > prevStamp ? ev : prevStamp > nextStamp ? prev : ev;
  const other = src === ev ? prev : ev;
  const types = normalizeChoicesRaw(src.eventTypes);
  const fallback = normalizeChoicesRaw(other.eventTypes);
  return {
    eventTypes: types.length > 0 ? types : fallback.length > 0 ? fallback : null,
    eventTypesAt:
      (typeof src.eventTypesAt === "string" && src.eventTypesAt) ||
      (typeof other.eventTypesAt === "string" && other.eventTypesAt) ||
      null,
  };
}

function mergeStateForWrite(
  current: Record<string, unknown>,
  incoming: Record<string, unknown>,
  _clientVersion: number,
  _cloudVersion: number,
): Record<string, unknown> {
  const curEvents = Array.isArray(current.events)
    ? (current.events as Array<Record<string, unknown>>)
    : [];
  const inEvents = Array.isArray(incoming.events)
    ? (incoming.events as Array<Record<string, unknown>>)
    : [];
  const deletedEventIds = mergeDeletedEventIds(
    current.deletedEventIds,
    incoming.deletedEventIds,
  );

  const byId = new Map<string, Record<string, unknown>>();
  for (const ev of curEvents) {
    const id = typeof ev?.id === "string" ? ev.id : "";
    if (!id || deletedEventIds[id]) continue;
    byId.set(id, { ...ev });
  }

  for (const ev of inEvents) {
    const id = typeof ev?.id === "string" ? ev.id : "";
    if (!id || deletedEventIds[id]) continue;
    const prev = byId.get(id);
    if (!prev) {
      byId.set(id, { ...ev });
      continue;
    }
    const prevDays = Array.isArray(prev.days)
      ? (prev.days as Array<Record<string, unknown>>)
      : [];
    const nextDays = Array.isArray(ev.days)
      ? (ev.days as Array<Record<string, unknown>>)
      : [];
    const deletedDayIds = mergeDeletedEventIds(
      prev.deletedDayIds,
      ev.deletedDayIds,
    );
    const dayById = new Map<string, Record<string, unknown>>();
    for (const d of prevDays) {
      const did = typeof d?.id === "string" ? d.id : "";
      if (!did || deletedDayIds[did]) continue;
      dayById.set(did, { ...d });
    }
    for (const d of nextDays) {
      const did = typeof d?.id === "string" ? d.id : "";
      if (!did || deletedDayIds[did]) continue;
      const pd = dayById.get(did);
      dayById.set(did, pd ? mergeDayRecords(pd, d) : { ...d });
    }
    const prevMeta = Date.parse(
      typeof prev.metaAt === "string" ? prev.metaAt : "",
    );
    const nextMeta = Date.parse(
      typeof ev.metaAt === "string" ? ev.metaAt : "",
    );
    const prevMetaMs = Number.isFinite(prevMeta) ? prevMeta : 0;
    const nextMetaMs = Number.isFinite(nextMeta) ? nextMeta : 0;
    const metaSrc =
      nextMetaMs > prevMetaMs ? ev : prevMetaMs > nextMetaMs ? prev : ev;
    const metaOther = metaSrc === ev ? prev : ev;
    byId.set(id, {
      ...prev,
      ...ev,
      // Name / place / range: newer metaAt wins (parity with client merge).
      name:
        (typeof metaSrc.name === "string" && metaSrc.name) ||
        (typeof metaOther.name === "string" && metaOther.name) ||
        "Event",
      workplaceName: pickDayField(
        metaSrc.workplaceName,
        metaOther.workplaceName,
      ),
      workplaceAddress: pickDayField(
        metaSrc.workplaceAddress,
        metaOther.workplaceAddress,
      ),
      workplaceTimeZone: pickDayField(
        metaSrc.workplaceTimeZone,
        metaOther.workplaceTimeZone,
      ),
      workplaceLat: pickDayField(metaSrc.workplaceLat, metaOther.workplaceLat),
      workplaceLng: pickDayField(metaSrc.workplaceLng, metaOther.workplaceLng),
      workplaceRadiusMeters: pickDayField(
        metaSrc.workplaceRadiusMeters,
        metaOther.workplaceRadiusMeters,
      ),
      rangeStart: pickDayField(metaSrc.rangeStart, metaOther.rangeStart),
      rangeEnd: pickDayField(metaSrc.rangeEnd, metaOther.rangeEnd),
      metaAt:
        nextMetaMs >= prevMetaMs
          ? ev.metaAt || prev.metaAt || null
          : prev.metaAt || ev.metaAt || null,
      ...pickEventTypesRaw(prev, ev),
      deletedDayIds,
      days: [...dayById.values()],
      projectManagementDeletedAt: pickProjectManagementDeletedAt(
        prev.projectManagementDeletedAt,
        ev.projectManagementDeletedAt,
      ),
    });
  }

  const incomingOrder = inEvents
    .map((e) => (typeof e?.id === "string" ? e.id : ""))
    .filter((id): id is string => Boolean(id) && !deletedEventIds[id]);
  const existingOnly = [...byId.keys()].filter(
    (id) => !incomingOrder.includes(id) && !deletedEventIds[id],
  );
  const events = [...incomingOrder, ...existingOnly]
    .map((id) => byId.get(id))
    .filter((e): e is Record<string, unknown> => Boolean(e));

  let activeEventId =
    (typeof incoming.activeEventId === "string" &&
      events.some((e) => e.id === incoming.activeEventId) &&
      incoming.activeEventId) ||
    (typeof current.activeEventId === "string" &&
      events.some((e) => e.id === current.activeEventId) &&
      current.activeEventId) ||
    (events[0]?.id as string | undefined) ||
    null;
  if (
    typeof activeEventId === "string" &&
    deletedEventIds[activeEventId]
  ) {
    activeEventId = (events[0]?.id as string | undefined) || null;
  }

  const curSettings =
    current.settings && typeof current.settings === "object"
      ? (current.settings as Record<string, unknown>)
      : {};
  const inSettings =
    incoming.settings && typeof incoming.settings === "object"
      ? (incoming.settings as Record<string, unknown>)
      : {};
  // Newer settingsAt wins rates/invoice fields, but never let an empty
  // telegramChatId wipe a non-empty one (dual-device rate edits were wiping
  // Telegram after #141 wholesale settings LWW).
  const settings = mergeSettingsByAt(curSettings, inSettings);

  return {
    ...current,
    ...incoming,
    settings,
    events,
    deletedEventIds,
    activeEventId,
    activeDayId:
      incoming.activeDayId ??
      (activeEventId === current.activeEventId ? current.activeDayId : null) ??
      null,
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
  if (!ready) {
    if (!allowMemoryFallback()) return null;
    return mem.get(id) || null;
  }
  if (!hasDatabase()) return mem.get(id) || null;
  const rows = await sql(
    "select payload, version, updated_at from app_state where id = $1",
    [id],
  );
  if (!rows) {
    if (!allowMemoryFallback()) return null;
    return mem.get(id) || null;
  }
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
  if (!ready || !hasDatabase()) {
    if (!allowMemoryFallback()) {
      throw new Error("storage_unavailable");
    }
    mem.set(id, { payload: scrubbed, version, updatedAt });
    return updatedAt;
  }
  const existing = await readRow(id);
  const wrote = !existing
    ? await sql(
        `insert into app_state (id, payload, version, updated_at)
         values ($1, $2::jsonb, $3, now())
         on conflict (id) do update
           set payload = excluded.payload,
               version = excluded.version,
               updated_at = now()`,
        [id, JSON.stringify(scrubbed), version],
      )
    : await sql(
        `update app_state
         set payload = $2::jsonb, version = $3, updated_at = now()
         where id = $1`,
        [id, JSON.stringify(scrubbed), version],
      );
  if (wrote === null) throw new Error("storage_unavailable");
  mem.set(id, { payload: scrubbed, version, updatedAt });
  return updatedAt;
}

function emptyVaultPayload(): Record<string, unknown> {
  return scrub({
    settings: {
      workplace: {
        name: "Tony",
        address: "",
        lat: 37.0742,
        lng: -93.2941,
        radiusMeters: 120,
        timeZone: "",
      },
      autoAddToCalendar: true,
      autoDownloadIcs: false,
      autoStopMaxHours: 0,
      autoStopAtEndOfDay: false,
      legacyAutoStopCleared: true,
      legacyAutoStopClearedV3: true,
      hourAlertThresholds: [10, 14],
      browserNotifications: true,
      telegramAlertsEnabled: true,
      telegramBotToken: "",
      telegramChatId: "",
      cloudSyncKey: "",
    },
    events: [],
    activeEventId: null,
    activeDayId: null,
    deletedEventIds: {},
  });
}

/** Drop the old Destiny demo seed once the vault has any real user event. */
function dropDemoDestinyIfRealEvents(
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const events = payload.events;
  if (!Array.isArray(events) || events.length === 0) return payload;
  const hasReal = events.some(
    (e) =>
      e &&
      typeof e === "object" &&
      (e as { id?: unknown }).id !== "ev_destiny",
  );
  if (!hasReal) return payload;
  const nextEvents = events.filter(
    (e) =>
      !(
        e &&
        typeof e === "object" &&
        (e as { id?: unknown }).id === "ev_destiny"
      ),
  );
  if (nextEvents.length === events.length) return payload;
  const activeEventId =
    payload.activeEventId === "ev_destiny"
      ? ((nextEvents[0] as { id?: string } | undefined)?.id ?? null)
      : payload.activeEventId ?? null;
  const activeDayId =
    payload.activeEventId === "ev_destiny" ? null : payload.activeDayId ?? null;
  return { ...payload, events: nextEvents, activeEventId, activeDayId };
}

/** Score vault richness so we can adopt orphaned pre-identity rows. */
function payloadScore(payload: Record<string, unknown> | null | undefined): number {
  if (!payload || typeof payload !== "object") return 0;
  const events = Array.isArray(payload.events) ? payload.events : [];
  let real = 0;
  let demo = 0;
  let timed = 0;
  let days = 0;
  for (const raw of events) {
    if (!raw || typeof raw !== "object") continue;
    const ev = raw as Record<string, unknown>;
    const id = typeof ev.id === "string" ? ev.id : "";
    if (id === "ev_destiny") demo += 1;
    else if (id) real += 1;
    const evDays = Array.isArray(ev.days) ? ev.days : [];
    days += evDays.length;
    for (const d of evDays) {
      if (
        d &&
        typeof d === "object" &&
        typeof (d as { startedAt?: unknown }).startedAt === "string" &&
        (d as { startedAt: string }).startedAt
      ) {
        timed += 1;
      }
    }
  }
  return real * 10_000 + timed * 100 + days * 10 + demo;
}

function eventIdsInPayload(payload: Record<string, unknown>): string[] {
  const events = Array.isArray(payload.events) ? payload.events : [];
  const ids: string[] = [];
  for (const raw of events) {
    if (!raw || typeof raw !== "object") continue;
    const id = (raw as { id?: unknown }).id;
    if (typeof id === "string" && id && id !== "ev_destiny") ids.push(id);
  }
  return ids;
}

/**
 * If a write would drop real events without tombstones, keep the richer
 * current vault. Intentional deletes still work when deletedEventIds lists them.
 * Day-level null wipes are already blocked in mergeStateForWrite.
 */
function refuseSparseOverwrite(
  current: Record<string, unknown>,
  incoming: Record<string, unknown>,
): Record<string, unknown> {
  const deleted = mergeDeletedEventIds(
    current.deletedEventIds,
    incoming.deletedEventIds,
  );
  const lost = eventIdsInPayload(current).filter(
    (id) => !eventIdsInPayload(incoming).includes(id) && !deleted[id],
  );
  if (lost.length === 0) return incoming;
  // Empty/partial publish sync tried to erase Destiny — refuse.
  return {
    ...current,
    deletedEventIds: deleted,
  };
}

/**
 * When the current identity vault is empty/sparse, adopt only from other
 * app_state rows already bound to this same Cursor sub in vault_owner.
 * Never adopt global pre-identity ids (main / state-v1 / vault-v2) or any
 * unowned row — those were shared deployment vaults and would copy another
 * user's hours into a new teammate on multi-user private apps.
 */
async function findRichestOwnedLegacyVault(
  excludeId: string,
  ownerSub: string,
): Promise<{
  payload: Record<string, unknown>;
  version: number;
  updatedAt: string;
  id: string;
} | null> {
  if (!ownerSub) return null;

  type Cand = {
    payload: Record<string, unknown>;
    version: number;
    updatedAt: string;
    id: string;
    score: number;
  };
  let best: Cand | null = null;

  const consider = (
    id: string,
    payload: Record<string, unknown>,
    version: number,
    updatedAt: string,
  ) => {
    if (!id || id === excludeId) return;
    const score = payloadScore(payload);
    if (score <= 0) return;
    if (!best || score > best.score) {
      best = { id, payload, version, updatedAt, score };
    }
  };

  const ownedIds = new Set<string>();

  if (hasDatabase()) {
    const owned = await sql(
      `select vault_id from vault_owner where owner_sub = $1`,
      [ownerSub],
    );
    if (owned) {
      for (const row of owned) {
        const vaultId =
          typeof row.vault_id === "string" ? row.vault_id : "";
        if (vaultId) ownedIds.add(vaultId);
      }
    }
  } else {
    for (const [vaultId, sub] of memOwners.entries()) {
      if (sub === ownerSub) ownedIds.add(vaultId);
    }
  }

  for (const id of ownedIds) {
    if (id === excludeId) continue;
    const row = await readRow(id);
    if (row) {
      consider(id, scrub(row.payload), row.version, row.updatedAt);
    }
  }

  return best
    ? {
        id: best.id,
        payload: best.payload,
        version: best.version,
        updatedAt: best.updatedAt,
      }
    : null;
}

/**
 * Read vault row, or create an empty one. Do NOT plant Destiny demo data —
 * the client's own events (e.g. ev_mx…) are the source of truth after Sync.
 * Empty identity vaults may copy only from vaults this same user already owns.
 */
async function readOrInitVault(
  id: string,
  ownerSub: string,
): Promise<{
  payload: Record<string, unknown>;
  version: number;
  updatedAt: string;
}> {
  const existing = await readRow(id);
  if (hasDatabase() && existing === null && !allowMemoryFallback()) {
    const probe = await sql(
      "select 1 as ok from app_state where id = $1",
      [id],
    );
    if (probe === null) throw new Error("storage_unavailable");
  }

  const currentScore = payloadScore(existing?.payload);
  const legacy = await findRichestOwnedLegacyVault(id, ownerSub);
  const legacyScore = legacy ? payloadScore(legacy.payload) : 0;

  if (legacy && legacyScore > currentScore) {
    const cleaned = dropDemoDestinyIfRealEvents(scrub(legacy.payload));
    const version = Math.max(existing?.version || 0, legacy.version) + 1;
    const updatedAt = await writeRow(id, cleaned, version);
    return { payload: cleaned, version, updatedAt };
  }

  if (existing) {
    const cleaned = dropDemoDestinyIfRealEvents(scrub(existing.payload));
    if (JSON.stringify(cleaned) !== JSON.stringify(existing.payload)) {
      const version = existing.version + 1;
      const updatedAt = await writeRow(id, cleaned, version);
      return { payload: cleaned, version, updatedAt };
    }
    return {
      payload: cleaned,
      version: existing.version,
      updatedAt: existing.updatedAt,
    };
  }
  const empty = emptyVaultPayload();
  const updatedAt = await writeRow(id, empty, 1);
  return { payload: empty, version: 1, updatedAt };
}

export async function OPTIONS(request: Request): Promise<Response> {
  return new Response(null, { status: 204, headers: cors(request) });
}

export async function GET(request: Request): Promise<Response> {
  try {
    const gated = await gate(request, "state-get", 60);
    if (gated instanceof Response) return gated;
    const ownerDenied = await assertOwner(gated.sub);
    if (ownerDenied) return ownerDenied;
    const row = await readOrInitVault(vaultIdFor(gated.sub), gated.sub);
    return json(request, 200, {
      ok: true,
      version: row.version,
      updatedAt: row.updatedAt,
      state: scrub(row.payload),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg === "storage_unavailable" || msg === "server_pepper_unset") {
      return json(request, 503, { ok: false, error: msg });
    }
    return json(request, 500, { ok: false, error: "read_failed" });
  }
}

export async function PUT(request: Request): Promise<Response> {
  try {
    const gated = await gate(request, "state-put", 40);
    if (gated instanceof Response) return gated;
    const ownerDenied = await assertOwner(gated.sub);
    if (ownerDenied) return ownerDenied;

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

    const id = vaultIdFor(gated.sub);
    const current = await readOrInitVault(id, gated.sub);
    const clientVersion =
      typeof body.version === "number" && Number.isFinite(body.version)
        ? body.version
        : 0;
    let mergedState = mergeStateForWrite(
      current.payload,
      body.state,
      clientVersion,
      current.version,
    );
    // Hard anti-wipe: never persist a sparser vault unless every dropped
    // real event is explicitly tombstoned (intentional delete).
    mergedState = refuseSparseOverwrite(current.payload, mergedState);
    const nextVersion = Math.max(current.version, clientVersion) + 1;
    const updatedAt = await writeRow(id, mergedState, nextVersion);
    return json(request, 200, {
      ok: true,
      version: nextVersion,
      updatedAt,
      protected: payloadScore(mergedState) >= payloadScore(current.payload),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg === "storage_unavailable" || msg === "server_pepper_unset") {
      return json(request, 503, { ok: false, error: msg });
    }
    return json(request, 500, { ok: false, error: "write_failed" });
  }
}

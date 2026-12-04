/**
 * Shared guards for hawerz server routes.
 * Production fails closed: HAWERZ_SYNC_KEY must be set (no shipped default).
 */
import { createHash, timingSafeEqual } from "node:crypto";

export const SYNC_HEADER = "x-hawerz-sync-key";

const rateBuckets = new Map<string, number[]>();

export function envSyncKey(): string {
  return String(process.env.HAWERZ_SYNC_KEY || "").trim();
}

/** Host-injected secret only — never a hardcoded fallback. */
export function expectedSyncKey(): string {
  return envSyncKey();
}

export function syncKeyConfigured(): boolean {
  return Boolean(envSyncKey());
}

export function readSyncKey(request: Request): string {
  return (
    request.headers.get(SYNC_HEADER)?.trim() ||
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ||
    ""
  );
}

export function syncKeyOk(request: Request): boolean {
  const provided = readSyncKey(request);
  const expected = expectedSyncKey();
  // Fail closed when the host secret is unset.
  if (!provided || !expected) return false;
  if (provided.length !== expected.length) return false;
  try {
    return timingSafeEqual(
      Buffer.from(provided, "utf8"),
      Buffer.from(expected, "utf8"),
    );
  } catch {
    return false;
  }
}

/** Stable private row id derived from the sync key (isolates stores per key). */
export function stateRowIdForKey(key: string): string {
  return createHash("sha256")
    .update(`hawerz-state-v1:${key}`)
    .digest("hex")
    .slice(0, 40);
}

export function clientIp(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]!.trim().slice(0, 64);
  return "unknown";
}

/**
 * Require a browser Origin (or Referer) matching this app host.
 * Missing both → reject (closes the curl-without-Origin bypass).
 */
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

/** Sliding-window rate limit. Returns false when over limit. */
export function rateLimitOk(
  key: string,
  limit: number,
  windowMs = 60_000,
): boolean {
  const now = Date.now();
  const prev = rateBuckets.get(key) || [];
  const next = prev.filter((t) => now - t < windowMs);
  if (next.length >= limit) {
    rateBuckets.set(key, next);
    return false;
  }
  next.push(now);
  rateBuckets.set(key, next);
  return true;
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

/** Gate used by every mutating/read API: sync key + browser origin + rate limit. */
export function gateApi(
  request: Request,
  opts: { bucket: string; limit: number },
): Response | null {
  if (!browserOriginOk(request)) {
    return forbidden("forbidden_origin");
  }
  if (!syncKeyConfigured()) {
    return misconfigured();
  }
  if (!syncKeyOk(request)) {
    return unauthorized({ hint: "set_sync_key_in_settings" });
  }
  const ip = clientIp(request);
  if (!rateLimitOk(`${opts.bucket}:${ip}`, opts.limit)) {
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

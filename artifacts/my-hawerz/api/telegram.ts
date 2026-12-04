/**
 * Telegram proxy — zero imports (host cannot load ../server for api routes).
 * Auth = HAWERZ_SYNC_KEY only. In-memory rate limit + chat bind.
 */

export const runtime = "nodejs";

type Body = {
  botToken?: string;
  chatId?: string;
  text?: string;
  keepUrl?: string;
  stopUrl?: string;
};

const SYNC_HEADER = "x-hawerz-sync-key";
const rateBuckets = new Map<string, number[]>();
const chatBind = new Map<string, string>();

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

function readSyncKey(request: Request): string {
  return (
    request.headers.get(SYNC_HEADER)?.trim() ||
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ||
    ""
  );
}

function syncOk(request: Request): boolean {
  const expected = env("HAWERZ_SYNC_KEY");
  const provided = readSyncKey(request);
  if (!expected || expected.length < 12 || !provided) return false;
  return safeEqual(provided, expected);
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

function urlOk(url: string, request: Request): boolean {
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

function clientIp(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]!.trim().slice(0, 64);
  return "unknown";
}

function rateOk(key: string, limit: number, windowMs = 60_000): boolean {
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

function json(
  request: Request,
  status: number,
  body: Record<string, unknown>,
): Response {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Headers": `Content-Type, ${SYNC_HEADER}, Authorization`,
    "Access-Control-Allow-Methods": "GET, PUT, POST, OPTIONS",
  };
  const origin = request.headers.get("origin");
  if (origin && originOk(request)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Vary"] = "Origin";
  }
  return Response.json(body, { status, headers });
}

export async function OPTIONS(request: Request): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Headers": `Content-Type, ${SYNC_HEADER}, Authorization`,
      "Access-Control-Allow-Methods": "GET, PUT, POST, OPTIONS",
      ...(request.headers.get("origin") && originOk(request)
        ? { "Access-Control-Allow-Origin": request.headers.get("origin")! }
        : {}),
    },
  });
}

export async function POST(request: Request): Promise<Response> {
  try {
    const ip = clientIp(request);
    if (!rateOk(`tg-pre:${ip}`, 40) || !rateOk(`tg:${ip}`, 10)) {
      return json(request, 429, { ok: false, error: "rate_limited" });
    }
    if (!originOk(request)) {
      return json(request, 403, { ok: false, error: "forbidden_origin" });
    }
    if (!env("HAWERZ_SYNC_KEY") || env("HAWERZ_SYNC_KEY").length < 12) {
      return json(request, 503, { ok: false, error: "sync_key_unset" });
    }
    if (!syncOk(request)) {
      return json(request, 401, {
        ok: false,
        error: "unauthorized",
        hint: "set_sync_key_in_settings",
      });
    }

    let body: Body;
    try {
      body = (await request.json()) as Body;
    } catch {
      return json(request, 400, { ok: false, error: "invalid_json" });
    }

    const envToken = env("TELEGRAM_BOT_TOKEN");
    const botToken = envToken || String(body.botToken || "").trim();
    const chatId = String(body.chatId || "").trim();
    const text = String(body.text || "").trim();

    if (!botToken || !chatId || !text) {
      return json(request, 400, { ok: false, error: "missing_fields" });
    }
    if (!/^\d+:[A-Za-z0-9_-]+$/.test(botToken) || botToken.length > 200) {
      return json(request, 400, { ok: false, error: "bad_token" });
    }
    if (chatId.length > 64 || text.length > 3500) {
      return json(request, 400, { ok: false, error: "bad_payload" });
    }

    const vault = "canonical";
    const bound = chatBind.get(vault);
    if (bound && bound !== chatId) {
      return json(request, 403, { ok: false, error: "chat_locked" });
    }
    if (!bound) chatBind.set(vault, chatId);

    const payload: Record<string, unknown> = { chat_id: chatId, text };
    const keepUrl = String(body.keepUrl || "").trim();
    const stopUrl = String(body.stopUrl || "").trim();
    if (keepUrl && stopUrl) {
      if (!urlOk(keepUrl, request) || !urlOk(stopUrl, request)) {
        return json(request, 400, { ok: false, error: "bad_urls" });
      }
      payload.reply_markup = {
        inline_keyboard: [
          [
            { text: "✅ Yes — keep going", url: keepUrl },
            { text: "🛑 No — clock out", url: stopUrl },
          ],
        ],
      };
    }

    const tg = await fetch(
      `https://api.telegram.org/bot${botToken}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
    );
    if (!tg.ok) {
      return json(request, 502, { ok: false, error: "telegram_failed" });
    }
    return json(request, 200, { ok: true, usedEnvToken: Boolean(envToken) });
  } catch {
    return Response.json(
      { ok: false, error: "handler_crash" },
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }
}

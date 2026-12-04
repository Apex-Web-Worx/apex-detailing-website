/**
 * Telegram send proxy — token never appears in browser URLs.
 * Requires HAWERZ_SYNC_KEY + browser Origin/Referer + rate limit.
 * Env TELEGRAM_BOT_TOKEN is only used after the sync key is verified.
 */
import {
  browserOriginOk,
  corsHeaders,
  gateApi,
  hostAllowedForUrl,
} from "./auth";

type Body = {
  botToken?: string;
  chatId?: string;
  text?: string;
  keepUrl?: string;
  stopUrl?: string;
};

export async function OPTIONS(request: Request): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: corsHeaders(request),
  });
}

export async function POST(request: Request): Promise<Response> {
  const denied = gateApi(request, { bucket: "telegram", limit: 20 });
  if (denied) {
    return new Response(denied.body, {
      status: denied.status,
      headers: { ...corsHeaders(request), ...Object.fromEntries(denied.headers) },
    });
  }

  // Defense in depth — gateApi already checked origin.
  if (!browserOriginOk(request)) {
    return Response.json(
      { ok: false, error: "forbidden_origin" },
      { status: 403, headers: corsHeaders(request) },
    );
  }

  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return Response.json(
      { ok: false, error: "invalid_json" },
      { status: 400, headers: corsHeaders(request) },
    );
  }

  const envToken =
    typeof process !== "undefined" && process.env?.TELEGRAM_BOT_TOKEN
      ? String(process.env.TELEGRAM_BOT_TOKEN).trim()
      : "";
  const bodyToken = String(body.botToken || "").trim();
  // Env token only reachable after sync-key auth above.
  const botToken = envToken || bodyToken;
  const chatId = String(body.chatId || "").trim();
  const text = String(body.text || "").trim();

  if (!botToken || !chatId || !text) {
    return Response.json(
      { ok: false, error: "missing_fields" },
      { status: 400, headers: corsHeaders(request) },
    );
  }
  if (!/^\d+:[A-Za-z0-9_-]+$/.test(botToken) || botToken.length > 200) {
    return Response.json(
      { ok: false, error: "bad_token" },
      { status: 400, headers: corsHeaders(request) },
    );
  }
  if (chatId.length > 64 || text.length > 3500) {
    return Response.json(
      { ok: false, error: "bad_payload" },
      { status: 400, headers: corsHeaders(request) },
    );
  }

  const payload: Record<string, unknown> = {
    chat_id: chatId,
    text,
  };
  const keepUrl = String(body.keepUrl || "").trim();
  const stopUrl = String(body.stopUrl || "").trim();
  if (keepUrl && stopUrl) {
    if (
      !hostAllowedForUrl(keepUrl, request) ||
      !hostAllowedForUrl(stopUrl, request)
    ) {
      return Response.json(
        { ok: false, error: "bad_urls" },
        { status: 400, headers: corsHeaders(request) },
      );
    }
    payload.reply_markup = {
      inline_keyboard: [
        [
          { text: "Yes — keep going", url: keepUrl },
          { text: "No — clock out", url: stopUrl },
        ],
      ],
    };
  }

  try {
    const tg = await fetch(
      `https://api.telegram.org/bot${botToken}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
    );
    if (!tg.ok) {
      return Response.json(
        { ok: false, error: "telegram_failed" },
        { status: 502, headers: corsHeaders(request) },
      );
    }
    return Response.json(
      { ok: true, usedEnvToken: Boolean(envToken) },
      { headers: corsHeaders(request) },
    );
  } catch {
    return Response.json(
      { ok: false, error: "telegram_unreachable" },
      { status: 502, headers: corsHeaders(request) },
    );
  }
}

/**
 * Telegram send proxy — token never appears in browser URLs.
 * Requires HAWERZ_SYNC_KEY + browser Origin/Referer + rate limit.
 * Env TELEGRAM_BOT_TOKEN is only used after the sync key is verified.
 * Prefer the host secret; body botToken is a local/dev fallback only.
 */
import {
  browserOriginOk,
  corsHeaders,
  gateApi,
  hostAllowedForUrl,
} from "./auth";

export const runtime = "nodejs";

type Body = {
  botToken?: string;
  chatId?: string;
  text?: string;
  keepUrl?: string;
  stopUrl?: string;
};

function envBotToken(): string {
  try {
    return String(
      (typeof process !== "undefined" && process.env?.TELEGRAM_BOT_TOKEN) || "",
    ).trim();
  } catch {
    return "";
  }
}

export async function OPTIONS(request: Request): Promise<Response> {
  try {
    return new Response(null, {
      status: 204,
      headers: corsHeaders(request),
    });
  } catch {
    return new Response(null, { status: 204 });
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const denied = gateApi(request, { bucket: "telegram", limit: 20 });
    if (denied) {
      return new Response(denied.body, {
        status: denied.status,
        headers: {
          ...corsHeaders(request),
          ...Object.fromEntries(denied.headers),
        },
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

    const envToken = envBotToken();
    const bodyToken = String(body.botToken || "").trim();
    // Prefer host secret after sync-key auth; body token only as local fallback.
    const botToken = envToken || bodyToken;
    const chatId = String(body.chatId || "").trim();
    const text = String(body.text || "").trim();

    if (!botToken || !chatId || !text) {
      return Response.json(
        {
          ok: false,
          error: "missing_fields",
          hint: envToken
            ? "need_chat_id"
            : "need_chat_id_or_TELEGRAM_BOT_TOKEN",
        },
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
      { ok: false, error: "handler_crash" },
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }
}

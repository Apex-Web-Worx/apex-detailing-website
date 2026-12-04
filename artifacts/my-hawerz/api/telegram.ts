/**
 * Telegram send proxy.
 * Auth: personal sync passphrase (vault) + origin + rate limits.
 * Bot token from TELEGRAM_BOT_TOKEN only after vault auth.
 */
import {
  SYNC_HEADER,
  browserOriginOk,
  clientIp,
  corsHeaders,
  gateApi,
  hostAllowedForUrl,
  rateLimitOk,
  readSyncKey,
  stateRowIdForKey,
  tooMany,
} from "../server/auth";

type Body = {
  botToken?: string;
  chatId?: string;
  text?: string;
  keepUrl?: string;
  stopUrl?: string;
};

/** First successful chat id per vault — later sends must match. */
const vaultChat = new Map<string, string>();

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
  if (!browserOriginOk(request)) {
    return new Response(null, { status: 204 });
  }
  return new Response(null, {
    status: 204,
    headers: corsHeaders(request),
  });
}

export async function POST(request: Request): Promise<Response> {
  try {
    const denied = gateApi(request, { bucket: "telegram", limit: 12 });
    if (denied) {
      return new Response(denied.body, {
        status: denied.status,
        headers: {
          ...corsHeaders(request),
          ...Object.fromEntries(denied.headers),
        },
      });
    }

    const ip = clientIp(request);
    if (!rateLimitOk(`telegram-send:${ip}`, 12)) {
      return tooMany();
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

    // Bind chat id to this vault so a stolen passphrase cannot spam arbitrary chats.
    const vault = stateRowIdForKey(readSyncKey(request));
    const bound = vaultChat.get(vault);
    if (bound && bound !== chatId) {
      return Response.json(
        { ok: false, error: "chat_locked", hint: "chat_id_bound_to_vault" },
        { status: 403, headers: corsHeaders(request) },
      );
    }
    if (!bound) vaultChat.set(vault, chatId);

    const payload: Record<string, unknown> = { chat_id: chatId, text };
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
      {
        status: 500,
        headers: {
          "Content-Type": "application/json",
          "Access-Control-Allow-Headers": `Content-Type, ${SYNC_HEADER}, Authorization`,
        },
      },
    );
  }
}

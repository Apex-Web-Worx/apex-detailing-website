/**
 * Telegram send proxy for the single hawerz vault.
 * Auth = HAWERZ_SYNC_KEY; chat id bound in Postgres; global rate limits.
 */
import {
  SYNC_HEADER,
  browserOriginOk,
  canonicalVaultId,
  clientIp,
  corsHeaders,
  gateApi,
  hostAllowedForUrl,
  rateLimitGlobal,
  syncKeyOk,
  tooMany,
} from "../server/auth";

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

async function boundChatId(vaultId: string): Promise<string | null> {
  try {
    const { sql } = await import("../server/db");
    const rows = await sql<{ chat_id: string }>(
      "select chat_id from telegram_chat_bind where vault_id = $1",
      [vaultId],
    );
    return rows[0]?.chat_id ?? null;
  } catch {
    return null;
  }
}

async function bindChatId(vaultId: string, chatId: string): Promise<void> {
  const { sql } = await import("../server/db");
  await sql(
    `insert into telegram_chat_bind (vault_id, chat_id, updated_at)
     values ($1, $2, now())
     on conflict (vault_id) do update
       set chat_id = excluded.chat_id, updated_at = now()`,
    [vaultId, chatId],
  );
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
    const denied = await gateApi(request, { bucket: "telegram", limit: 10 });
    if (denied) {
      return new Response(denied.body, {
        status: denied.status,
        headers: {
          ...corsHeaders(request),
          ...Object.fromEntries(denied.headers),
        },
      });
    }
    if (!syncKeyOk(request)) {
      return Response.json(
        { ok: false, error: "unauthorized" },
        { status: 401, headers: corsHeaders(request) },
      );
    }

    const ip = clientIp(request);
    if (!(await rateLimitGlobal(`telegram-send:${ip}`, 10))) {
      return tooMany();
    }
    if (!(await rateLimitGlobal("telegram-send:vault", 10))) {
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

    const vault = canonicalVaultId();
    const bound = await boundChatId(vault);
    if (bound && bound !== chatId) {
      return Response.json(
        { ok: false, error: "chat_locked", hint: "chat_id_bound_to_vault" },
        { status: 403, headers: corsHeaders(request) },
      );
    }
    if (!bound) {
      try {
        await bindChatId(vault, chatId);
      } catch {
        /* table may not exist yet on first local boot without migrate */
      }
    }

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

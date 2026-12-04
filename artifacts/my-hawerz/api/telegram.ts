/**
 * Server route: browser POSTs JSON here; this host talks to Telegram.
 * Bot token stays out of browser navigation URLs, history, and image beacons.
 *
 * Token source (first match):
 * 1) TELEGRAM_BOT_TOKEN env (Cursor App secret) — preferred for production
 * 2) botToken in the JSON body — for local/dev or when the user pastes a token
 */

type Body = {
  botToken?: string;
  chatId?: string;
  text?: string;
  keepUrl?: string;
  stopUrl?: string;
};

export async function POST(request: Request): Promise<Response> {
  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return Response.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }

  if (!isSameOriginOrAllowed(request)) {
    return Response.json({ ok: false, error: "forbidden_origin" }, { status: 403 });
  }

  const envToken =
    typeof process !== "undefined" && process.env?.TELEGRAM_BOT_TOKEN
      ? String(process.env.TELEGRAM_BOT_TOKEN).trim()
      : "";
  const bodyToken = String(body.botToken || "").trim();
  const botToken = envToken || bodyToken;
  const chatId = String(body.chatId || "").trim();
  const text = String(body.text || "").trim();

  if (!botToken || !chatId || !text) {
    return Response.json({ ok: false, error: "missing_fields" }, { status: 400 });
  }
  if (!/^\d+:[A-Za-z0-9_-]+$/.test(botToken) || botToken.length > 200) {
    return Response.json({ ok: false, error: "bad_token" }, { status: 400 });
  }
  if (chatId.length > 64 || text.length > 3500) {
    return Response.json({ ok: false, error: "bad_payload" }, { status: 400 });
  }

  const payload: Record<string, unknown> = {
    chat_id: chatId,
    text,
  };
  const keepUrl = String(body.keepUrl || "").trim();
  const stopUrl = String(body.stopUrl || "").trim();
  if (keepUrl && stopUrl) {
    if (!isAllowedDeepLink(keepUrl, request) || !isAllowedDeepLink(stopUrl, request)) {
      return Response.json({ ok: false, error: "bad_urls" }, { status: 400 });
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
    // Token is only ever placed in this server→Telegram URL — never in browser URLs.
    const tg = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!tg.ok) {
      return Response.json({ ok: false, error: "telegram_failed" }, { status: 502 });
    }
    return Response.json({ ok: true, usedEnvToken: Boolean(envToken) });
  } catch {
    return Response.json({ ok: false, error: "telegram_unreachable" }, { status: 502 });
  }
}

function isSameOriginOrAllowed(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) {
    // Same-origin navigations / some clients omit Origin; require a Referer match instead.
    const referer = request.headers.get("referer");
    if (!referer) return true; // local tooling / curl
    try {
      return hostAllowed(new URL(referer).host, request);
    } catch {
      return false;
    }
  }
  try {
    return hostAllowed(new URL(origin).host, request);
  } catch {
    return false;
  }
}

function hostAllowed(host: string, request: Request): boolean {
  const reqHost = new URL(request.url).host;
  if (host === reqHost) return true;
  if (host === "localhost" || host === "127.0.0.1") return true;
  if (host.endsWith(".apps.grok.bot") || host === "apps.grok.bot") return true;
  return false;
}

function isAllowedDeepLink(url: string, request: Request): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    if (u.protocol === "http:" && u.hostname !== "localhost" && u.hostname !== "127.0.0.1") {
      return false;
    }
    return hostAllowed(u.host, request);
  } catch {
    return false;
  }
}

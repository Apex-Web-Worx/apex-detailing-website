/** Browser alerts + Telegram via server proxy (token never in browser). */

export function parseHourAlerts(raw: string | number[] | null | undefined): number[] {
  if (Array.isArray(raw)) {
    return normalizeHours(raw);
  }
  if (typeof raw !== "string" || !raw.trim()) return [];
  return normalizeHours(
    raw
      .split(/[,;\s]+/)
      .map((part) => Number(part.trim()))
      .filter((n) => Number.isFinite(n)),
  );
}

function normalizeHours(values: number[]): number[] {
  const unique = new Set<number>();
  for (const value of values) {
    const hour = Math.round(value * 10) / 10;
    if (hour > 0 && hour <= 48) unique.add(hour);
  }
  return [...unique].sort((a, b) => a - b);
}

export function formatHourAlerts(hours: number[]): string {
  return hours.map((h) => String(h)).join(", ");
}

export async function ensureBrowserNotificationPermission(): Promise<boolean> {
  if (typeof window === "undefined" || !("Notification" in window)) return false;
  if (Notification.permission === "granted") return true;
  if (Notification.permission === "denied") return false;
  try {
    const result = await Notification.requestPermission();
    return result === "granted";
  } catch {
    return false;
  }
}

export function showBrowserNotification(
  title: string,
  body: string,
): boolean {
  if (typeof window === "undefined" || !("Notification" in window)) return false;
  if (Notification.permission !== "granted") return false;
  try {
    const note = new Notification(title, {
      body,
      tag: `hawerz-${title.slice(0, 24)}`,
      silent: false,
    });
    window.setTimeout(() => note.close(), 12_000);
    return true;
  } catch {
    return false;
  }
}

/** Deep-link base: current origin when available, else the live hawerz host. */
export function appBaseUrl(): string {
  if (typeof window !== "undefined" && window.location?.origin) {
    const { protocol, hostname, origin } = window.location;
    if (protocol === "https:" || hostname === "localhost" || hostname === "127.0.0.1") {
      return origin.replace(/\/$/, "");
    }
  }
  return "https://hawerz.apps.grok.bot";
}

/**
 * Yes/No deep links use query params (not hash). Telegram’s in-app browser
 * on phone often drops or mishandles `#…` fragments; `?tg=` survives.
 */
export function telegramDecisionUrl(
  action: "keep" | "stop",
  eventId: string,
  dayId: string,
  hours: number,
  nonce: string,
): string {
  const q = new URLSearchParams({
    tg: action,
    e: eventId,
    d: dayId,
    h: String(hours),
    n: nonce,
  });
  return `${appBaseUrl()}/?${q.toString()}`;
}

export type TelegramAction = {
  action: "keep" | "stop";
  eventId: string;
  dayId: string;
  hours: number;
  nonce: string;
};

function parseTelegramParams(
  action: string | null,
  params: URLSearchParams,
): TelegramAction | null {
  if (action !== "keep" && action !== "stop") return null;
  const eventId = params.get("e");
  const dayId = params.get("d");
  const hours = Number(params.get("h"));
  const nonce = params.get("n") || "";
  if (!eventId || !dayId || !Number.isFinite(hours) || !nonce) return null;
  return { action, eventId, dayId, hours, nonce };
}

/** Prefer `?tg=keep|stop&…` (phone-safe); fall back to legacy `#/telegram/…`. */
export function readTelegramActionFromHash(
  hash = typeof window !== "undefined" ? window.location.hash : "",
): TelegramAction | null {
  const raw = hash.replace(/^#/, "");
  const match = /^\/telegram\/(keep|stop)\?(.+)$/.exec(raw);
  if (!match) return null;
  return parseTelegramParams(match[1]!, new URLSearchParams(match[2]));
}

export function readTelegramActionFromSearch(
  search = typeof window !== "undefined" ? window.location.search : "",
): TelegramAction | null {
  const params = new URLSearchParams(
    search.startsWith("?") ? search.slice(1) : search,
  );
  return parseTelegramParams(params.get("tg"), params);
}

export function readTelegramActionFromLocation(
  search = typeof window !== "undefined" ? window.location.search : "",
  hash = typeof window !== "undefined" ? window.location.hash : "",
): TelegramAction | null {
  return readTelegramActionFromSearch(search) || readTelegramActionFromHash(hash);
}

export function newAlertNonce(): string {
  try {
    if (typeof crypto !== "undefined" && crypto.randomUUID) {
      return crypto.randomUUID().replace(/-/g, "").slice(0, 16);
    }
  } catch {
    /* fall through */
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Send Telegram via same-origin POST /api/telegram.
 * Auth = Cursor sign-in; bot token is server-only.
 */
export type TelegramSendResult = {
  ok: boolean;
  error?: string;
};

function telegramErrorHint(status: number, error?: string): string {
  if (status === 401 || error === "identity_required" || error === "identity_unavailable") {
    return "Publish hawerz as Private and open it signed in to Cursor";
  }
  if (status === 503 || error === "bot_token_unset") {
    return "Server TELEGRAM_BOT_TOKEN isn’t set in Cursor secrets";
  }
  if (error === "vault_unclaimed" || error === "wrong_owner") {
    return "Sign in with the same Cursor account that owns hawerz, then try again";
  }
  if (error === "chat_locked") {
    return "This vault is locked to another Telegram chat id";
  }
  if (error === "missing_fields" || error === "chat_id_unset") {
    return "Need Telegram chat id in Settings";
  }
  if (error === "chat_id_mismatch") {
    return "Telegram chat id must match Settings — update it there, sync, retry";
  }
  if (error === "chat_not_found") {
    return "Telegram chat id not found — open your bot, tap Start, paste the numeric chat id";
  }
  if (error === "bot_blocked") {
    return "Bot can’t message you — open the bot in Telegram and tap Start";
  }
  if (error === "bad_server_token") {
    return "TELEGRAM_BOT_TOKEN on the server looks wrong";
  }
  if (error === "telegram_failed") {
    return "Telegram rejected the send — open your bot, tap Start, check chat id";
  }
  if (error === "preview_blocked") {
    return "Open the live Private app signed in (preview can’t send Telegram)";
  }
  if (status === 429 || error === "rate_limited") {
    return "Too many Telegram tries — wait a minute and try again";
  }
  return "Telegram send failed — sync hours, check chat id, then try again";
}

export async function sendTelegramMessage(
  _botToken: string,
  chatId: string,
  text: string,
  opts?: { keepUrl?: string; stopUrl?: string; syncKey?: string },
): Promise<TelegramSendResult> {
  const chat = chatId.trim();
  if (!chat) return { ok: false, error: "Add Telegram chat id in Settings" };
  if (!text.trim()) return { ok: false, error: "Nothing to send" };

  try {
    const res = await fetch("/api/telegram", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      credentials: "include",
      cache: "no-store",
      // chatId is resolved server-side from vault Settings only.
      body: JSON.stringify({
        text,
        keepUrl: opts?.keepUrl,
        stopUrl: opts?.stopUrl,
      }),
    });
    const raw = await res.text();
    if (/^\s*<!doctype|^\s*<html/i.test(raw)) {
      return {
        ok: false,
        error: "Not signed in — open hawerz signed in to Cursor, then retry",
      };
    }
    let data: { ok?: boolean; error?: string; detail?: string } | null = null;
    try {
      data = JSON.parse(raw) as {
        ok?: boolean;
        error?: string;
        detail?: string;
      };
    } catch {
      if (/FUNCTION_INVOCATION_FAILED|Internal Server Error/i.test(raw)) {
        return {
          ok: false,
          error: "Server Telegram API is down — try again after a republish",
        };
      }
    }
    if (!res.ok || !data?.ok) {
      const hint = telegramErrorHint(res.status, data?.error);
      const detail = data?.detail?.trim();
      return {
        ok: false,
        error: detail ? `${hint} (${detail})` : hint,
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: "Network error — check connection and try again",
    };
  }
}

export function milestoneMessage(
  eventName: string,
  dayName: string,
  hours: number,
): { title: string; body: string; telegram: string } {
  const label = Number.isInteger(hours) ? `${hours}` : hours.toFixed(1);
  const title = `${label}h in 1 min`;
  const body = `${eventName} · ${dayName} — almost at ${label}h`;
  const telegram =
    `⏱️ ${label}h in 1 minute — ${eventName} / ${dayName}\n` +
    `Keep going or clock out before you hit ${label}h?`;
  return { title, body, telegram };
}

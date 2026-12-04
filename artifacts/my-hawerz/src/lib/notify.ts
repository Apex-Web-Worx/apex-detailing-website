/** Browser alerts + Telegram via server proxy (token never in browser URLs). */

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

export function telegramDecisionUrl(
  action: "keep" | "stop",
  eventId: string,
  dayId: string,
  hours: number,
  nonce: string,
): string {
  const q = new URLSearchParams({
    e: eventId,
    d: dayId,
    h: String(hours),
    n: nonce,
  });
  return `${appBaseUrl()}/#/telegram/${action}?${q.toString()}`;
}

export type TelegramAction = {
  action: "keep" | "stop";
  eventId: string;
  dayId: string;
  hours: number;
  nonce: string;
};

export function readTelegramActionFromHash(
  hash = typeof window !== "undefined" ? window.location.hash : "",
): TelegramAction | null {
  const raw = hash.replace(/^#/, "");
  const match = /^\/telegram\/(keep|stop)\?(.+)$/.exec(raw);
  if (!match) return null;
  const params = new URLSearchParams(match[2]);
  const eventId = params.get("e");
  const dayId = params.get("d");
  const hours = Number(params.get("h"));
  const nonce = params.get("n") || "";
  if (!eventId || !dayId || !Number.isFinite(hours) || !nonce) return null;
  return {
    action: match[1] as "keep" | "stop",
    eventId,
    dayId,
    hours,
    nonce,
  };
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
 * Auth = user cloud passphrase; bot token is server-only.
 */
export type TelegramSendResult = {
  ok: boolean;
  error?: string;
};

function telegramErrorHint(status: number, error?: string): string {
  if (status === 401 || error === "unauthorized") {
    return "Cloud passphrase doesn’t match — check Settings on both devices";
  }
  if (status === 503 || error === "server_pepper_unset" || error === "bot_token_unset") {
    return "Server secrets aren’t set — check Cursor app secrets";
  }
  if (error === "vault_unclaimed") {
    return "Sync hours once before sending Telegram";
  }
  if (error === "chat_locked") {
    return "This vault is locked to another Telegram chat id";
  }
  if (error === "vault_cap") {
    return "Cloud vault is full — contact support if this persists";
  }
  if (error === "missing_fields") {
    return "Need Telegram chat id in Settings";
  }
  if (error === "bad_server_token") {
    return "TELEGRAM_BOT_TOKEN on the server looks wrong";
  }
  if (error === "telegram_failed") {
    return "Telegram rejected the send — open your bot, tap Start, check chat id";
  }
  if (status === 429 || error === "rate_limited") {
    return "Too many Telegram tries — wait a minute and try again";
  }
  if (error === "forbidden_origin") {
    return "Open hawerz from https://hawerz.apps.grok.bot (not a bookmark copy)";
  }
  return "Telegram send failed — check cloud passphrase, chat id, and bot Start";
}

export async function sendTelegramMessage(
  _botToken: string,
  chatId: string,
  text: string,
  opts?: { keepUrl?: string; stopUrl?: string; syncKey?: string },
): Promise<TelegramSendResult> {
  const chat = chatId.trim();
  const vaultPass = String(opts?.syncKey || "").trim();
  if (!chat) return { ok: false, error: "Add Telegram chat id in Settings" };
  if (!text.trim()) return { ok: false, error: "Nothing to send" };
  if (!vaultPass || vaultPass.length < 16) {
    return {
      ok: false,
      error: "Add your cloud passphrase in Settings (16+ chars), then Sync hours",
    };
  }

  try {
    // No keepalive — Safari iOS has dropped keepalive POSTs with bodies.
    // Bot token is server-only (TELEGRAM_BOT_TOKEN); never send it from the browser.
    const res = await fetch("/api/telegram", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-hawerz-vault-pass": vaultPass,
      },
      body: JSON.stringify({
        chatId: chat,
        text,
        keepUrl: opts?.keepUrl,
        stopUrl: opts?.stopUrl,
      }),
    });
    const raw = await res.text();
    let data: { ok?: boolean; error?: string } | null = null;
    try {
      data = JSON.parse(raw) as { ok?: boolean; error?: string };
    } catch {
      if (/FUNCTION_INVOCATION_FAILED|Internal Server Error/i.test(raw)) {
        return {
          ok: false,
          error: "Server Telegram API is down — try again after a republish",
        };
      }
    }
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: telegramErrorHint(res.status, data?.error),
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
  const title = `${label}h on the clock`;
  const body = `${eventName} · ${dayName} has reached ${label} hours. Still working?`;
  return {
    title,
    body,
    telegram:
      `⏱️ hawerz · hour check\n` +
      `📍 ${eventName} / ${dayName}\n` +
      `🔥 Hit ${label} hours on the clock\n\n` +
      `✅ Yes — keep the clock running\n` +
      `🛑 No — clock out now`,
  };
}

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
 * Send Telegram via same-origin POST /api/telegram so the bot token is never
 * placed in a browser navigation URL, query string, or image beacon.
 * Requires cloud sync key (matches HAWERZ_SYNC_KEY) for authorization.
 */
export async function sendTelegramMessage(
  botToken: string,
  chatId: string,
  text: string,
  opts?: { keepUrl?: string; stopUrl?: string; syncKey?: string },
): Promise<boolean> {
  const token = botToken.trim();
  const chat = chatId.trim();
  const syncKey = String(opts?.syncKey || "").trim();
  // Token may be empty when the published host has TELEGRAM_BOT_TOKEN set.
  if (!chat || !text.trim() || !syncKey) return false;

  try {
    const res = await fetch("/api/telegram", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-hawerz-sync-key": syncKey,
      },
      body: JSON.stringify({
        ...(token ? { botToken: token } : {}),
        chatId: chat,
        text,
        keepUrl: opts?.keepUrl,
        stopUrl: opts?.stopUrl,
      }),
      keepalive: true,
    });
    if (!res.ok) return false;
    const data = (await res.json().catch(() => null)) as { ok?: boolean } | null;
    return Boolean(data?.ok);
  } catch {
    return false;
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
      `hawerz — ${eventName} / ${dayName} hit ${label} hours.\n\n` +
      `Yes = keep the clock running.\n` +
      `No = clock out now.`,
  };
}

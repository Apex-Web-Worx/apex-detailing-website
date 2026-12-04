/** Browser + optional Telegram hour-milestone alerts (client-only). */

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

/**
 * Send via Telegram Bot API. Browser CORS often blocks reading the response,
 * so we fire a GET (works for sendMessage) and also use an image beacon fallback.
 * Bot token + chat id stay on-device in localStorage — never committed.
 */
export function sendTelegramMessage(
  botToken: string,
  chatId: string,
  text: string,
): boolean {
  const token = botToken.trim();
  const chat = chatId.trim();
  if (!token || !chat || !text.trim()) return false;

  const url =
    `https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage` +
    `?chat_id=${encodeURIComponent(chat)}` +
    `&text=${encodeURIComponent(text)}`;

  let fired = false;
  try {
    void fetch(url, { mode: "no-cors", keepalive: true }).catch(() => {
      /* opaque / network */
    });
    fired = true;
  } catch {
    /* ignore */
  }

  try {
    const img = new Image();
    img.referrerPolicy = "no-referrer";
    img.src = url;
    fired = true;
  } catch {
    /* ignore */
  }

  return fired;
}

export function milestoneMessage(
  eventName: string,
  dayName: string,
  hours: number,
): { title: string; body: string; telegram: string } {
  const label = Number.isInteger(hours) ? `${hours}` : hours.toFixed(1);
  const title = `${label}h on the clock`;
  const body = `${eventName} · ${dayName} has reached ${label} hours.`;
  return {
    title,
    body,
    telegram: `⏱ My hawerz — ${body}`,
  };
}

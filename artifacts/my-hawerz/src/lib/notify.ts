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

/** Live app origin used for Telegram Yes/No deep links. */
export function appBaseUrl(): string {
  if (typeof window === "undefined") return "https://hawerz.apps.grok.bot";
  const path = window.location.pathname.replace(/\/$/, "");
  return `${window.location.origin}${path}` || window.location.origin;
}

export function telegramDecisionUrl(
  action: "keep" | "stop",
  eventId: string,
  dayId: string,
  hours: number,
): string {
  const q = new URLSearchParams({
    e: eventId,
    d: dayId,
    h: String(hours),
  });
  return `${appBaseUrl()}/#/telegram/${action}?${q.toString()}`;
}

export type TelegramAction = {
  action: "keep" | "stop";
  eventId: string;
  dayId: string;
  hours: number;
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
  if (!eventId || !dayId || !Number.isFinite(hours)) return null;
  return {
    action: match[1] as "keep" | "stop",
    eventId,
    dayId,
    hours,
  };
}

/**
 * POST sendMessage via a hidden form so the token stays in the request path
 * (Telegram’s required shape) and is not mirrored into an Image beacon URL.
 */
function postTelegramSendMessage(
  botToken: string,
  fields: Record<string, string>,
): boolean {
  if (typeof document === "undefined") return false;
  try {
    const iframeName = "hawerz-tg-frame";
    let iframe = document.getElementById(iframeName) as HTMLIFrameElement | null;
    if (!iframe) {
      iframe = document.createElement("iframe");
      iframe.id = iframeName;
      iframe.name = iframeName;
      iframe.title = "Telegram";
      iframe.setAttribute("aria-hidden", "true");
      iframe.style.display = "none";
      document.body.appendChild(iframe);
    }

    const form = document.createElement("form");
    form.method = "POST";
    form.action = `https://api.telegram.org/bot${botToken}/sendMessage`;
    form.target = iframeName;
    form.style.display = "none";
    for (const [key, value] of Object.entries(fields)) {
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = key;
      input.value = value;
      form.appendChild(input);
    }
    document.body.appendChild(form);
    form.submit();
    window.setTimeout(() => form.remove(), 2_000);
    return true;
  } catch {
    return false;
  }
}

export function sendTelegramMessage(
  botToken: string,
  chatId: string,
  text: string,
  opts?: { keepUrl?: string; stopUrl?: string },
): boolean {
  const token = botToken.trim();
  const chat = chatId.trim();
  if (!token || !chat || !text.trim()) return false;

  const fields: Record<string, string> = {
    chat_id: chat,
    text,
  };

  if (opts?.keepUrl && opts?.stopUrl) {
    fields.reply_markup = JSON.stringify({
      inline_keyboard: [
        [
          { text: "Yes — keep going", url: opts.keepUrl },
          { text: "No — clock out", url: opts.stopUrl },
        ],
      ],
    });
  }

  return postTelegramSendMessage(token, fields);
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
      `My hawerz — ${eventName} / ${dayName} hit ${label} hours.\n\n` +
      `Yes = keep the clock running.\n` +
      `No = clock out now.`,
  };
}

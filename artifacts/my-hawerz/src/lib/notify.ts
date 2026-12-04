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

/** Always deep-link Telegram buttons to the live hawerz site. */
export const LIVE_HAWERZ_URL = "https://hawerz.apps.grok.bot";

export function appBaseUrl(): string {
  return LIVE_HAWERZ_URL;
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
  return `${LIVE_HAWERZ_URL}/#/telegram/${action}?${q.toString()}`;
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

function buildSendMessageUrl(
  token: string,
  fields: Record<string, string>,
): string {
  const q = new URLSearchParams(fields);
  return `https://api.telegram.org/bot${token}/sendMessage?${q.toString()}`;
}

/**
 * Fire sendMessage several ways — browsers block CORS reads, but the request
 * can still reach Telegram (GET worked for earlier hawerz tests).
 */
function fireTelegramSend(
  token: string,
  fields: Record<string, string>,
): boolean {
  const url = buildSendMessageUrl(token, fields);
  let fired = false;

  try {
    void fetch(url, { mode: "no-cors", keepalive: true, method: "GET" }).catch(
      () => {
        /* opaque */
      },
    );
    fired = true;
  } catch {
    /* ignore */
  }

  if (typeof document !== "undefined") {
    try {
      const iframeName = "hawerz-tg-frame";
      let iframe = document.getElementById(
        iframeName,
      ) as HTMLIFrameElement | null;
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
      form.action = `https://api.telegram.org/bot${token}/sendMessage`;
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
  }

  return fired;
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

  return fireTelegramSend(token, fields);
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

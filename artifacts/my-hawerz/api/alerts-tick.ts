/**
 * Background hour alerts when hawerz is closed.
 * Auth = HAWERZ_CRON_SECRET (or HAWERZ_SYNC_KEY fallback) — never Cursor cookies.
 * Uses each vault's saved telegramChatId only (no client-supplied chat ids).
 */

export const runtime = "nodejs";

const APP_ORIGIN = "https://hawerz.apps.grok.bot";
const HOUR_ALERT_LEAD_MS = 1 * 60 * 1000;
const MAX_VAULTS_PER_TICK = 30;

type SqlFn = {
  query: (
    text: string,
    params?: unknown[],
  ) => Promise<Record<string, unknown>[]>;
};

let sqlFn: SqlFn | undefined;
const memRate = new Map<string, number[]>();

function env(name: string): string {
  try {
    const g = globalThis as {
      process?: { env?: Record<string, string | undefined> };
    };
    return String(g.process?.env?.[name] || "").trim();
  } catch {
    return "";
  }
}

function json(
  status: number,
  body: Record<string, unknown>,
): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

function clientIp(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]!.trim().slice(0, 64);
  return "unknown";
}

function rateMem(key: string, limit: number, windowMs = 60_000): boolean {
  const now = Date.now();
  const prev = memRate.get(key) || [];
  const next = prev.filter((t) => now - t < windowMs);
  if (next.length >= limit) {
    memRate.set(key, next);
    return false;
  }
  next.push(now);
  memRate.set(key, next);
  return true;
}

function cronSecretOk(request: Request): boolean {
  const auth = request.headers.get("authorization") || "";
  const bearer = auth.replace(/^Bearer\s+/i, "").trim();
  const header = (request.headers.get("x-hawerz-cron") || "").trim();
  const provided = bearer || header;
  if (!provided || provided.length < 16) return false;
  const primary = env("HAWERZ_CRON_SECRET");
  const fallback = env("HAWERZ_SYNC_KEY");
  const expected = primary || fallback;
  if (!expected || expected.length < 16) return false;
  if (provided.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < provided.length; i++) {
    diff |= provided.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

async function getSql(): Promise<SqlFn | null> {
  const databaseUrl = env("DATABASE_URL");
  if (!databaseUrl) return null;
  if (sqlFn) return sqlFn;
  try {
    const mod = await import("@neondatabase/serverless");
    const client = mod.neon(databaseUrl);
    sqlFn = {
      query: async (text, params = []) => {
        const result = await client.query(text, params);
        if (Array.isArray(result)) return result as Record<string, unknown>[];
        const rows = (result as { rows?: Record<string, unknown>[] })?.rows;
        return Array.isArray(rows) ? rows : [];
      },
    };
    return sqlFn;
  } catch {
    sqlFn = undefined;
    return null;
  }
}

async function sql(
  text: string,
  params: unknown[] = [],
): Promise<Record<string, unknown>[] | null> {
  try {
    const client = await getSql();
    if (!client) return null;
    return await client.query(text, params);
  } catch {
    sqlFn = undefined;
    return null;
  }
}

function dayPhase(day: Record<string, unknown>): "ready" | "running" | "finished" {
  if (!day.startedAt) return "ready";
  if (!day.endedAt) return "running";
  return "finished";
}

function dueHourAlerts(
  day: Record<string, unknown>,
  thresholds: number[],
  nowMs: number,
): number[] {
  if (!day.startedAt || day.endedAt) return [];
  const startMs = new Date(String(day.startedAt)).getTime();
  if (Number.isNaN(startMs) || nowMs < startMs) return [];
  const elapsedH = (nowMs - startMs) / 3_600_000;
  const leadH = HOUR_ALERT_LEAD_MS / 3_600_000;
  const already = new Set(
    Array.isArray(day.alertedHours)
      ? (day.alertedHours as unknown[]).filter((h) => typeof h === "number")
      : [],
  );
  return thresholds
    .filter((h) => h > 0 && elapsedH >= h - leadH && !already.has(h))
    .sort((a, b) => a - b);
}

function liveClockTarget(
  events: Array<Record<string, unknown>>,
  activeEventId: unknown,
  activeDayId: unknown,
): { event: Record<string, unknown>; day: Record<string, unknown> } | null {
  if (typeof activeEventId === "string" && typeof activeDayId === "string") {
    const event = events.find((e) => e.id === activeEventId);
    const days = Array.isArray(event?.days)
      ? (event!.days as Array<Record<string, unknown>>)
      : [];
    const day = days.find((d) => d.id === activeDayId);
    if (event && day && dayPhase(day) === "running") return { event, day };
  }
  const running: Array<{
    event: Record<string, unknown>;
    day: Record<string, unknown>;
  }> = [];
  for (const event of events) {
    const days = Array.isArray(event.days)
      ? (event.days as Array<Record<string, unknown>>)
      : [];
    for (const day of days) {
      if (dayPhase(day) === "running") running.push({ event, day });
    }
  }
  return running.length === 1 ? running[0]! : null;
}

function newAlertNonce(): string {
  try {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
      return crypto.randomUUID().replace(/-/g, "").slice(0, 16);
    }
  } catch {
    /* fall through */
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

function decisionUrl(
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
  return `${APP_ORIGIN}/#/telegram/${action}?${q.toString()}`;
}

function milestoneTelegram(
  eventName: string,
  dayName: string,
  hours: number,
): string {
  const label = Number.isInteger(hours) ? `${hours}` : hours.toFixed(1);
  return (
    `⏱️ ${label}h in 1 minute — ${eventName} / ${dayName}\n` +
    `Keep going or clock out before you hit ${label}h?`
  );
}

async function sendTelegram(
  botToken: string,
  chatId: string,
  text: string,
  keepUrl: string,
  stopUrl: string,
): Promise<boolean> {
  const tg = await fetch(
    `https://api.telegram.org/bot${botToken}/sendMessage`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        disable_web_page_preview: true,
        reply_markup: {
          inline_keyboard: [
            [
              { text: "✅ Yes — keep going", url: keepUrl },
              { text: "🛑 No — clock out", url: stopUrl },
            ],
          ],
        },
      }),
    },
  );
  return tg.ok;
}

function patchDayAlert(
  payload: Record<string, unknown>,
  eventId: string,
  dayId: string,
  alertedHours: number[],
  alertNonce: string,
): Record<string, unknown> {
  const events = Array.isArray(payload.events)
    ? (payload.events as Array<Record<string, unknown>>)
    : [];
  return {
    ...payload,
    events: events.map((ev) => {
      if (ev.id !== eventId) return ev;
      const days = Array.isArray(ev.days)
        ? (ev.days as Array<Record<string, unknown>>)
        : [];
      return {
        ...ev,
        days: days.map((d) =>
          d.id === dayId ? { ...d, alertedHours, alertNonce } : d,
        ),
      };
    }),
  };
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Headers": "Authorization, Content-Type, x-hawerz-cron",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Cache-Control": "private, no-store",
    },
  });
}

export async function POST(request: Request): Promise<Response> {
  try {
    const ip = clientIp(request);
    if (!rateMem(`alerts-tick:${ip}`, 30)) {
      return json(429, { ok: false, error: "rate_limited" });
    }
    // Reject browser sync/vault headers — this route is cron-only.
    if (
      request.headers.get("x-hawerz-sync-key") ||
      request.headers.get("x-hawerz-vault-pass")
    ) {
      return json(400, { ok: false, error: "client_secrets_rejected" });
    }
    if (!cronSecretOk(request)) {
      return json(401, { ok: false, error: "cron_unauthorized" });
    }

    const botToken = env("TELEGRAM_BOT_TOKEN");
    if (!botToken || !/^\d+:[A-Za-z0-9_-]+$/.test(botToken)) {
      return json(503, { ok: false, error: "bot_token_unset" });
    }
    if (!env("DATABASE_URL")) {
      return json(503, { ok: false, error: "storage_unavailable" });
    }

    const rows = await sql(
      `select vo.vault_id, a.payload, a.version
       from vault_owner vo
       join app_state a on a.id = vo.vault_id
       order by a.updated_at desc
       limit $1`,
      [MAX_VAULTS_PER_TICK],
    );
    if (!rows) {
      return json(503, { ok: false, error: "storage_unavailable" });
    }

    const nowMs = Date.now();
    let checked = 0;
    let sent = 0;
    let skipped = 0;

    for (const row of rows) {
      checked += 1;
      const vaultId = typeof row.vault_id === "string" ? row.vault_id : "";
      if (!vaultId) continue;

      const payload =
        typeof row.payload === "string"
          ? (JSON.parse(row.payload) as Record<string, unknown>)
          : (row.payload as Record<string, unknown>);
      if (!payload || typeof payload !== "object") {
        skipped += 1;
        continue;
      }

      const settings =
        payload.settings && typeof payload.settings === "object"
          ? (payload.settings as Record<string, unknown>)
          : {};
      if (settings.telegramAlertsEnabled === false) {
        skipped += 1;
        continue;
      }
      const chatId = String(settings.telegramChatId || "").trim();
      if (!chatId || chatId.length > 64) {
        skipped += 1;
        continue;
      }

      const thresholds = Array.isArray(settings.hourAlertThresholds)
        ? (settings.hourAlertThresholds as unknown[]).filter(
            (h): h is number => typeof h === "number" && h > 0 && h <= 48,
          )
        : [10, 14];
      if (!thresholds.length) {
        skipped += 1;
        continue;
      }

      const events = Array.isArray(payload.events)
        ? (payload.events as Array<Record<string, unknown>>)
        : [];
      const live = liveClockTarget(
        events,
        payload.activeEventId,
        payload.activeDayId,
      );
      if (!live) {
        skipped += 1;
        continue;
      }

      const due = dueHourAlerts(live.day, thresholds, nowMs);
      if (!due.length) {
        skipped += 1;
        continue;
      }

      const hours = due[due.length - 1]!;
      const eventId = String(live.event.id || "");
      const dayId = String(live.day.id || "");
      if (!eventId || !dayId) {
        skipped += 1;
        continue;
      }

      const nonce = newAlertNonce();
      const eventName = String(live.event.name || "Event");
      const dayName = String(live.day.name || "Day");
      const text = milestoneTelegram(eventName, dayName, hours);
      const ok = await sendTelegram(
        botToken,
        chatId,
        text,
        decisionUrl("keep", eventId, dayId, hours, nonce),
        decisionUrl("stop", eventId, dayId, hours, nonce),
      );
      if (!ok) {
        skipped += 1;
        continue;
      }

      const prevAlerted = Array.isArray(live.day.alertedHours)
        ? (live.day.alertedHours as number[])
        : [];
      const alertedHours = [...prevAlerted, ...due];
      const nextPayload = patchDayAlert(
        payload,
        eventId,
        dayId,
        alertedHours,
        nonce,
      );
      const version = (Number(row.version) || 1) + 1;
      const wrote = await sql(
        `update app_state
         set payload = $2::jsonb, version = $3, updated_at = now()
         where id = $1`,
        [vaultId, JSON.stringify(nextPayload), version],
      );
      if (wrote === null) {
        skipped += 1;
        continue;
      }
      sent += 1;
    }

    return json(200, {
      ok: true,
      checked,
      sent,
      skipped,
      at: new Date(nowMs).toISOString(),
    });
  } catch {
    return json(500, { ok: false, error: "handler_crash" });
  }
}

/** Health / manual probe — same cron auth, no sends. */
export async function GET(request: Request): Promise<Response> {
  if (!cronSecretOk(request)) {
    return json(401, { ok: false, error: "cron_unauthorized" });
  }
  return json(200, {
    ok: true,
    route: "alerts-tick",
    hint: "POST with cron secret to fire due Telegram hour alerts",
  });
}

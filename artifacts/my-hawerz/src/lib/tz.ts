/** Timezone helpers for workplace-local wall clocks. */

export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

export type ZonedParts = {
  y: number;
  m: number; // 0-11
  day: number;
  h: number;
  min: number;
  s: number;
  weekday: string; // Sun, Mon, ...
};

export function zonedParts(date: Date, timeZone: string): ZonedParts {
  // hour12:false is more reliable across browsers than hourCycle alone.
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    weekday: "short",
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "0";
  let h = Number(get("hour"));
  // Some engines emit 24:00 for midnight — normalize to 0.
  if (h === 24) h = 0;
  return {
    y: Number(get("year")),
    m: Number(get("month")) - 1,
    day: Number(get("day")),
    h,
    min: Number(get("minute")),
    s: Number(get("second")),
    weekday: get("weekday"),
  };
}

/** Zone offset at `date`: milliseconds to add to local wall time to get UTC. */
export function zoneOffsetMs(date: Date, timeZone: string): number {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      timeZoneName: "longOffset",
    }).formatToParts(date);
    const raw =
      parts.find((p) => p.type === "timeZoneName")?.value || "GMT";
    // GMT, GMT-6, GMT-06:00, GMT+5:30
    if (raw === "GMT" || raw === "UTC") return 0;
    const m = /GMT([+-])(\d{1,2})(?::?(\d{2}))?/.exec(raw);
    if (!m) return fallbackOffsetMs(date, timeZone);
    const sign = m[1] === "-" ? -1 : 1;
    const hours = Number(m[2]);
    const mins = Number(m[3] || "0");
    // GMT-06:00 means local = UTC - 6h → UTC = local - (offset) where offset is -6h
    // offsetMs from UTC to local is sign * (h*3600+m*60)*1000 with sign of GMT±
    // For GMT-06:00, offset from UTC is -6h; UTC = wall - offset = wall - (-6h) = wall+6h
    return sign * (hours * 3_600_000 + mins * 60_000);
  } catch {
    return fallbackOffsetMs(date, timeZone);
  }
}

function fallbackOffsetMs(date: Date, timeZone: string): number {
  const p = zonedParts(date, timeZone);
  const asUtc = Date.UTC(p.y, p.m, p.day, p.h, p.min, p.s);
  return asUtc - date.getTime();
}

/**
 * Map workplace wall time → absolute Date (UTC instant).
 * Uses GMT offset from Intl (handles DST) with an iterative refine.
 */
export function zonedWallTimeToUtc(
  y: number,
  monthIndex: number,
  day: number,
  h: number,
  min: number,
  s: number,
  timeZone: string,
): Date {
  // First guess: treat wall stamp as UTC, then subtract the zone’s UTC offset.
  const wallAsUtc = Date.UTC(y, monthIndex, day, h, min, s);
  let guess = new Date(wallAsUtc);

  for (let i = 0; i < 5; i++) {
    const offset = zoneOffsetMs(guess, timeZone);
    // local = UTC + offset  ⇒  UTC = local - offset
    // Here `offset` from longOffset GMT-6 is -6h, so UTC = wall - (-6h) = wall+6h
    // Our zoneOffsetMs returns the GMT± numeric as (local - UTC), i.e. GMT-6 → -6h.
    const next = new Date(wallAsUtc - offset);
    if (next.getTime() === guess.getTime()) break;
    guess = next;
  }

  // Verify / nudge if formatter still disagrees (DST edges).
  for (let i = 0; i < 3; i++) {
    const p = zonedParts(guess, timeZone);
    const got = Date.UTC(p.y, p.m, p.day, p.h, p.min, p.s);
    const want = wallAsUtc;
    const delta = want - got;
    if (delta === 0) break;
    guess = new Date(guess.getTime() + delta);
  }

  return guess;
}

/** Format a Date as `YYYY-MM-DDTHH:mm` in the given zone (for datetime-local). */
export function toZonedInputValue(date: Date, timeZone: string): string {
  const p = zonedParts(date, timeZone);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.y}-${pad(p.m + 1)}-${pad(p.day)}T${pad(p.h)}:${pad(p.min)}`;
}

/** Parse datetime-local value as wall time in zone → Date instant. */
export function fromZonedInputValue(
  value: string,
  timeZone: string,
): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  return zonedWallTimeToUtc(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    Number(m[4]),
    Number(m[5]),
    0,
    timeZone,
  );
}

/**
 * If clock-out is at/before clock-in (e.g. 9am → 3am same date), treat it as
 * overnight and roll the end forward one workplace calendar day.
 */
export function ensureEndAfterStart(
  start: Date,
  end: Date,
  timeZone?: string | null,
): { end: Date; rolledOvernight: boolean } {
  if (end.getTime() > start.getTime()) {
    return { end, rolledOvernight: false };
  }
  const tz = effectiveTimeZone(timeZone);
  const p = zonedParts(end, tz);
  const next = zonedWallTimeToUtc(p.y, p.m, p.day + 1, p.h, p.min, p.s, tz);
  if (next.getTime() > start.getTime()) {
    return { end: next, rolledOvernight: true };
  }
  // Fallback: +24h until after start (handles odd DST / identical times).
  let rolled = new Date(end.getTime());
  let guard = 0;
  while (rolled.getTime() <= start.getTime() && guard < 3) {
    rolled = new Date(rolled.getTime() + 24 * 60 * 60 * 1000);
    guard += 1;
  }
  return { end: rolled, rolledOvernight: true };
}

export function formatZonedDateTime(date: Date, timeZone: string): string {
  return date.toLocaleString(undefined, {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function shortTimeZoneLabel(timeZone: string, at = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      timeZoneName: "short",
    }).formatToParts(at);
    return parts.find((p) => p.type === "timeZoneName")?.value || timeZone;
  } catch {
    return timeZone;
  }
}

/** Effective zone for the app: workplace if set, otherwise the phone’s zone. */
export function effectiveTimeZone(workplaceTz?: string | null): string {
  return workplaceTz?.trim() || browserTimeZone();
}

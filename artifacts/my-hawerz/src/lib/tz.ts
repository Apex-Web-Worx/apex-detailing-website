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
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    weekday: "short",
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "0";
  return {
    y: Number(get("year")),
    m: Number(get("month")) - 1,
    day: Number(get("day")),
    h: Number(get("hour") === "24" ? "0" : get("hour")),
    min: Number(get("minute")),
    s: Number(get("second")),
    weekday: get("weekday"),
  };
}

/** Map workplace wall time → absolute Date (UTC instant). */
export function zonedWallTimeToUtc(
  y: number,
  monthIndex: number,
  day: number,
  h: number,
  min: number,
  s: number,
  timeZone: string,
): Date {
  let guess = new Date(Date.UTC(y, monthIndex, day, h, min, s));
  for (let i = 0; i < 4; i++) {
    const p = zonedParts(guess, timeZone);
    const asUtcMs = Date.UTC(p.y, p.m, p.day, p.h, p.min, p.s);
    const wantedMs = Date.UTC(y, monthIndex, day, h, min, s);
    const delta = wantedMs - asUtcMs;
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

/** Parse datetime-local value as wall time in zone → ISO instant. */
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

/** Night window: 10:00 PM → 6:00 AM (local time). */

export const NIGHT_START_HOUR = 22;
export const NIGHT_END_HOUR = 6;

export type HourSplit = {
  totalMs: number;
  dayMs: number;
  nightMs: number;
};

export type WorkSession = {
  id: string;
  workplaceName: string;
  startedAt: string;
  endedAt: string | null;
  source: "geo" | "manual";
  calendarSyncedAt?: string | null;
};

function localParts(d: Date) {
  return {
    y: d.getFullYear(),
    m: d.getMonth(),
    day: d.getDate(),
    h: d.getHours(),
    min: d.getMinutes(),
    s: d.getSeconds(),
    ms: d.getMilliseconds(),
  };
}

/** True when local clock is inside the night band [22:00, 06:00). */
export function isNightHour(date: Date): boolean {
  const h = date.getHours();
  return h >= NIGHT_START_HOUR || h < NIGHT_END_HOUR;
}

/**
 * Split a continuous interval into day vs night milliseconds by walking
 * local-time night/day boundaries (10pm and 6am).
 */
export function splitHours(start: Date, end: Date): HourSplit {
  if (end.getTime() <= start.getTime()) {
    return { totalMs: 0, dayMs: 0, nightMs: 0 };
  }

  let cursor = new Date(start.getTime());
  let dayMs = 0;
  let nightMs = 0;

  while (cursor.getTime() < end.getTime()) {
    const night = isNightHour(cursor);
    const nextBoundary = nextBandBoundary(cursor);
    const sliceEnd = Math.min(nextBoundary.getTime(), end.getTime());
    const slice = sliceEnd - cursor.getTime();
    if (night) nightMs += slice;
    else dayMs += slice;
    cursor = new Date(sliceEnd);
  }

  return { totalMs: dayMs + nightMs, dayMs, nightMs };
}

/** Next local 06:00 or 22:00 after `from` (or equal only if exactly on boundary → next). */
export function nextBandBoundary(from: Date): Date {
  const p = localParts(from);
  const candidates: Date[] = [];

  // Today's 06:00 and 22:00, tomorrow's 06:00 and 22:00
  for (const dayOffset of [0, 1]) {
    for (const hour of [NIGHT_END_HOUR, NIGHT_START_HOUR]) {
      const d = new Date(p.y, p.m, p.day + dayOffset, hour, 0, 0, 0);
      if (d.getTime() > from.getTime()) candidates.push(d);
    }
  }

  candidates.sort((a, b) => a.getTime() - b.getTime());
  return candidates[0]!;
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours === 0 && minutes === 0) return `${seconds}s`;
  if (hours === 0) {
    return seconds === 0 ? `${minutes}m` : `${minutes}m ${seconds}s`;
  }
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

export function formatHoursDecimal(ms: number): string {
  return (ms / 3_600_000).toFixed(2);
}

export function sessionSplit(session: WorkSession, now = new Date()): HourSplit {
  const start = new Date(session.startedAt);
  const end = session.endedAt ? new Date(session.endedAt) : now;
  return splitHours(start, end);
}

export function sumSplits(sessions: WorkSession[], now = new Date()): HourSplit {
  return sessions.reduce(
    (acc, s) => {
      const part = sessionSplit(s, now);
      return {
        totalMs: acc.totalMs + part.totalMs,
        dayMs: acc.dayMs + part.dayMs,
        nightMs: acc.nightMs + part.nightMs,
      };
    },
    { totalMs: 0, dayMs: 0, nightMs: 0 },
  );
}

export function newSessionId(): string {
  return `sh_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

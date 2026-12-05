import type { EventDay, HourEvent } from "./hours";
import {
  daySplit,
  flyTags,
  formatDuration,
  formatHoursDecimal,
  formatLocalDate,
  parseLocalDate,
  summarizeSplit,
} from "./hours";
import { openExternalUrl, shouldAvoidWindowOpen } from "./platform";

export { shouldAvoidWindowOpen } from "./platform";

function pad(n: number, w = 2) {
  return String(n).padStart(w, "0");
}

export function toIcsUtc(date: Date): string {
  return (
    date.getUTCFullYear().toString() +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    "T" +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds()) +
    "Z"
  );
}

/** YYYYMMDD local date for Google all-day / ICS DATE values. */
export function toGoogleDateOnly(d: Date): string {
  return (
    d.getFullYear().toString() +
    pad(d.getMonth() + 1) +
    pad(d.getDate())
  );
}

export function toGoogleDates(start: Date, end: Date): string {
  return `${toIcsUtc(start)}/${toIcsUtc(end)}`;
}

/** Google all-day ranges use exclusive end date. */
export function toGoogleAllDayDates(startIso: string, endIso: string): string | null {
  const start = parseLocalDate(startIso);
  const end = parseLocalDate(endIso);
  if (!start || !end || end < start) return null;
  const endExclusive = new Date(end.getTime());
  endExclusive.setDate(endExclusive.getDate() + 1);
  return `${toGoogleDateOnly(start)}/${toGoogleDateOnly(endExclusive)}`;
}

function escapeIcs(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

export function dayCalendarUid(event: HourEvent, day: EventDay): string {
  return `${event.id}-${day.id}@my-hawerz`;
}

export function dayTitle(event: HourEvent, day: EventDay): string {
  const split = daySplit(day);
  const tags = flyTags(day);
  const tagPart = tags.length ? ` [${tags.join(" · ")}]` : "";
  const weekend =
    split.weekendMs > 0
      ? ` · weekend ${formatDuration(split.weekendMs)}`
      : "";
  const ot =
    split.overtimeMs > 0
      ? ` · OT ${formatDuration(split.overtimeMs)}`
      : "";
  return `${event.name} — ${day.name}${tagPart} — ${formatDuration(split.totalMs)} (night ${formatDuration(split.nightMs)}${weekend}${ot})`;
}

export function dayDescription(event: HourEvent, day: EventDay): string {
  const split = daySplit(day);
  const tags = flyTags(day);
  return [
    `Event: ${event.name}`,
    `Day: ${day.name}`,
    day.calendarDate ? `Date: ${day.calendarDate}` : null,
    tags.length ? `Travel: ${tags.join(", ")}` : null,
    `Workplace: ${event.workplaceName}`,
    "",
    "Hours counted:",
    `  Total: ${formatDuration(split.totalMs)} (${formatHoursDecimal(split.totalMs)} h)`,
    `  Day (6am–10pm): ${formatDuration(split.dayMs)} (${formatHoursDecimal(split.dayMs)} h)`,
    `  Night (10pm–6am): ${formatDuration(split.nightMs)} (${formatHoursDecimal(split.nightMs)} h)`,
    `  Weekday: ${formatDuration(split.weekdayMs)} (${formatHoursDecimal(split.weekdayMs)} h)`,
    `  Weekend: ${formatDuration(split.weekendMs)} (${formatHoursDecimal(split.weekendMs)} h)`,
    `  Overtime (info · after 8h): ${formatDuration(split.overtimeMs)} (${formatHoursDecimal(split.overtimeMs)} h)`,
    "",
    `Started: ${day.startedAt ? new Date(day.startedAt).toLocaleString() : "—"}`,
    `Ended: ${day.endedAt ? new Date(day.endedAt).toLocaleString() : "in progress"}`,
    `Source: ${day.source}`,
    "",
    "Tip: If you still have the all-day planned block for this event, you can delete or ignore it — this timed entry has the real hours.",
    "",
    summarizeSplit(split),
  ]
    .filter(Boolean)
    .join("\n");
}

export function placeholderTitle(event: HourEvent): string {
  return `${event.name} (planned)`;
}

export function placeholderDescription(event: HourEvent): string {
  const dayLines = event.days
    .map((d) => {
      const tags = flyTags(d);
      return `• ${d.name}${d.calendarDate ? ` — ${d.calendarDate}` : ""}${
        tags.length ? ` [${tags.join(", ")}]` : ""
      }`;
    })
    .join("\n");
  return [
    `Planned event (no clock times yet).`,
    `Workplace: ${event.workplaceName}`,
    event.rangeStart && event.rangeEnd
      ? `Dates: ${event.rangeStart} → ${event.rangeEnd}`
      : null,
    "",
    "Days:",
    dayLines || "• (set days in My hawerz)",
    "",
    "After each day is finished in the app, a timed calendar entry is added with counted day / night / weekend hours.",
  ]
    .filter(Boolean)
    .join("\n");
}

export function buildGooglePlaceholderUrl(event: HourEvent): string | null {
  if (!event.rangeStart || !event.rangeEnd) return null;
  const dates = toGoogleAllDayDates(event.rangeStart, event.rangeEnd);
  if (!dates) return null;
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: placeholderTitle(event),
    dates,
    details: placeholderDescription(event),
    location: event.workplaceName,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function buildIcsPlaceholder(event: HourEvent): string | null {
  if (!event.rangeStart || !event.rangeEnd) return null;
  const start = parseLocalDate(event.rangeStart);
  const end = parseLocalDate(event.rangeEnd);
  if (!start || !end || end < start) return null;
  const endExclusive = new Date(end.getTime());
  endExclusive.setDate(endExclusive.getDate() + 1);
  const uid = `${event.id}-planned@my-hawerz`;
  const stamp = toIcsUtc(new Date());
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//My hawerz//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${toGoogleDateOnly(start)}`,
    `DTEND;VALUE=DATE:${toGoogleDateOnly(endExclusive)}`,
    `SUMMARY:${escapeIcs(placeholderTitle(event))}`,
    `DESCRIPTION:${escapeIcs(placeholderDescription(event))}`,
    `LOCATION:${escapeIcs(event.workplaceName)}`,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

export function downloadPlaceholderIcs(event: HourEvent): boolean {
  const ics = buildIcsPlaceholder(event);
  if (!ics) return false;
  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const slug = event.name.replace(/\s+/g, "-").toLowerCase().slice(0, 40);
  a.download = `${slug || "event"}-planned.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return true;
}

export function openGooglePlaceholder(event: HourEvent): boolean {
  const url = buildGooglePlaceholderUrl(event);
  if (!url) return false;
  // Mobile / PWA: stay in app — placeholder .ics instead of navigating away.
  if (shouldAvoidWindowOpen()) {
    return downloadPlaceholderIcs(event);
  }
  return openExternalUrl(url);
}

export function buildGoogleCalendarUrl(
  event: HourEvent,
  day: EventDay,
): string | null {
  if (!day.startedAt || !day.endedAt) return null;
  const start = new Date(day.startedAt);
  const end = new Date(day.endedAt);
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: dayTitle(event, day),
    dates: toGoogleDates(start, end),
    details: dayDescription(event, day),
    location: event.workplaceName,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function buildIcsEvent(event: HourEvent, day: EventDay): string | null {
  if (!day.startedAt || !day.endedAt) return null;
  const start = new Date(day.startedAt);
  const end = new Date(day.endedAt);
  const stamp = toIcsUtc(new Date());
  const sequence = day.calendarSyncedAt ? "2" : "0";

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//My hawerz//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${dayCalendarUid(event, day)}`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${toIcsUtc(start)}`,
    `DTEND:${toIcsUtc(end)}`,
    `SUMMARY:${escapeIcs(dayTitle(event, day))}`,
    `DESCRIPTION:${escapeIcs(dayDescription(event, day))}`,
    `LOCATION:${escapeIcs(event.workplaceName)}`,
    `SEQUENCE:${sequence}`,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

export function downloadIcs(event: HourEvent, day: EventDay): boolean {
  const ics = buildIcsEvent(event, day);
  if (!ics) return false;
  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const slug = `${event.name}-${day.name}`
    .replace(/\s+/g, "-")
    .toLowerCase()
    .slice(0, 50);
  a.download = `${slug || "event"}-${day.id}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return true;
}

export function openGoogleCalendar(event: HourEvent, day: EventDay): boolean {
  const url = buildGoogleCalendarUrl(event, day);
  if (!url) return false;
  // Mobile / installed PWA: window.open replaces the WebView → white screen.
  // Prefer .ics so Calendar.app / Files open without leaving hawerz.
  if (shouldAvoidWindowOpen()) {
    return downloadIcs(event, day);
  }
  return openExternalUrl(url);
}

/**
 * Cancel ICS for a previously imported timed day (same UID).
 * Works for events added via .ics download — not for Google “TEMPLATE” web creates.
 */
export function buildCancelIcs(event: HourEvent, day: EventDay): string | null {
  if (!day.startedAt || !day.endedAt) return null;
  const start = new Date(day.startedAt);
  const end = new Date(day.endedAt);
  const stamp = toIcsUtc(new Date());
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//My hawerz//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:CANCEL",
    "BEGIN:VEVENT",
    `UID:${dayCalendarUid(event, day)}`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${toIcsUtc(start)}`,
    `DTEND:${toIcsUtc(end)}`,
    `SUMMARY:${escapeIcs(dayTitle(event, day))}`,
    "STATUS:CANCELLED",
    "SEQUENCE:1",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

export function downloadCancelIcs(event: HourEvent, day: EventDay): boolean {
  const ics = buildCancelIcs(event, day);
  if (!ics) return false;
  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `cancel-${day.id}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return true;
}

export function buildCancelPlaceholderIcs(event: HourEvent): string | null {
  if (!event.rangeStart || !event.rangeEnd) return null;
  const start = parseLocalDate(event.rangeStart);
  const end = parseLocalDate(event.rangeEnd);
  if (!start || !end || end < start) return null;
  const endExclusive = new Date(end.getTime());
  endExclusive.setDate(endExclusive.getDate() + 1);
  const stamp = toIcsUtc(new Date());
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//My hawerz//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:CANCEL",
    "BEGIN:VEVENT",
    `UID:${event.id}-planned@my-hawerz`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${toGoogleDateOnly(start)}`,
    `DTEND;VALUE=DATE:${toGoogleDateOnly(endExclusive)}`,
    `SUMMARY:${escapeIcs(placeholderTitle(event))}`,
    "STATUS:CANCELLED",
    "SEQUENCE:1",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

/**
 * TEMP/dev helper: one METHOD:CANCEL calendar with every previously synced
 * planned block + timed day (same UIDs as the original .ics imports).
 */
export function buildBulkCancelIcs(events: HourEvent[]): {
  ics: string | null;
  timedCount: number;
  placeholderCount: number;
  dates: string[];
} {
  const stamp = toIcsUtc(new Date());
  const vevents: string[] = [];
  const dates = new Set<string>();
  let timedCount = 0;
  let placeholderCount = 0;

  for (const event of events) {
    if (event.placeholderSyncedAt && event.rangeStart && event.rangeEnd) {
      const start = parseLocalDate(event.rangeStart);
      const end = parseLocalDate(event.rangeEnd);
      if (start && end && end >= start) {
        const endExclusive = new Date(end.getTime());
        endExclusive.setDate(endExclusive.getDate() + 1);
        vevents.push(
          [
            "BEGIN:VEVENT",
            `UID:${event.id}-planned@my-hawerz`,
            `DTSTAMP:${stamp}`,
            `DTSTART;VALUE=DATE:${toGoogleDateOnly(start)}`,
            `DTEND;VALUE=DATE:${toGoogleDateOnly(endExclusive)}`,
            `SUMMARY:${escapeIcs(placeholderTitle(event))}`,
            "STATUS:CANCELLED",
            "SEQUENCE:1",
            "END:VEVENT",
          ].join("\r\n"),
        );
        placeholderCount += 1;
        dates.add(event.rangeStart);
      }
    }

    for (const day of event.days) {
      if (!day.calendarSyncedAt || !day.startedAt || !day.endedAt) continue;
      const start = new Date(day.startedAt);
      const end = new Date(day.endedAt);
      vevents.push(
        [
          "BEGIN:VEVENT",
          `UID:${dayCalendarUid(event, day)}`,
          `DTSTAMP:${stamp}`,
          `DTSTART:${toIcsUtc(start)}`,
          `DTEND:${toIcsUtc(end)}`,
          `SUMMARY:${escapeIcs(dayTitle(event, day))}`,
          "STATUS:CANCELLED",
          "SEQUENCE:1",
          "END:VEVENT",
        ].join("\r\n"),
      );
      timedCount += 1;
      const iso =
        day.calendarDate ||
        day.startedAt.slice(0, 10) ||
        null;
      if (iso) dates.add(iso);
    }
  }

  if (vevents.length === 0) {
    return { ics: null, timedCount: 0, placeholderCount: 0, dates: [] };
  }

  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//My hawerz//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:CANCEL",
    ...vevents,
    "END:VCALENDAR",
    "",
  ].join("\r\n");

  return {
    ics,
    timedCount,
    placeholderCount,
    dates: [...dates].sort(),
  };
}

export function downloadBulkCancelIcs(events: HourEvent[]): {
  downloaded: boolean;
  timedCount: number;
  placeholderCount: number;
  dates: string[];
} {
  const built = buildBulkCancelIcs(events);
  if (!built.ics) {
    return {
      downloaded: false,
      timedCount: 0,
      placeholderCount: 0,
      dates: [],
    };
  }
  const blob = new Blob([built.ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `hawerz-cancel-all-${toIcsUtc(new Date()).slice(0, 8)}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return {
    downloaded: true,
    timedCount: built.timedCount,
    placeholderCount: built.placeholderCount,
    dates: built.dates,
  };
}

/** Open Google Calendar on that local day so the old entry is easy to remove. */
export function openGoogleDayView(isoDate: string | null | undefined): boolean {
  if (!isoDate) return false;
  const d = parseLocalDate(isoDate);
  if (!d) return false;
  const url = `https://calendar.google.com/calendar/u/0/r/day/${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
  return openExternalUrl(url);
}

/** Open month view covering the earliest cleanup date (for leftover TEMPLATE events). */
export function openGoogleMonthView(isoDate: string | null | undefined): boolean {
  if (!isoDate) return false;
  const d = parseLocalDate(isoDate);
  if (!d) return false;
  const url = `https://calendar.google.com/calendar/u/0/r/month/${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
  return openExternalUrl(url);
}

/** @deprecated kept for callers that imported formatLocalDate via calendar */
export { formatLocalDate };

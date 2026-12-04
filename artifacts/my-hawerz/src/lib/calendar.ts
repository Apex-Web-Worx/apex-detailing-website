import type { EventDay, HourEvent } from "./hours";
import {
  daySplit,
  flyTags,
  formatDuration,
  formatHoursDecimal,
  summarizeSplit,
} from "./hours";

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

export function toGoogleDates(start: Date, end: Date): string {
  return `${toIcsUtc(start)}/${toIcsUtc(end)}`;
}

export function dayTitle(event: HourEvent, day: EventDay): string {
  const split = daySplit(day);
  const tags = flyTags(day);
  const tagPart = tags.length ? ` [${tags.join(" · ")}]` : "";
  const weekend =
    split.weekendMs > 0
      ? ` · weekend ${formatDuration(split.weekendMs)}`
      : "";
  return `${event.name} — ${day.name}${tagPart} — ${formatDuration(split.totalMs)} (night ${formatDuration(split.nightMs)}${weekend})`;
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
    "",
    `Started: ${day.startedAt ? new Date(day.startedAt).toLocaleString() : "—"}`,
    `Ended: ${day.endedAt ? new Date(day.endedAt).toLocaleString() : "in progress"}`,
    `Source: ${day.source}`,
    "",
    summarizeSplit(split),
  ]
    .filter(Boolean)
    .join("\n");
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
  const uid = `${event.id}-${day.id}@my-hawerz`;
  const stamp = toIcsUtc(new Date());
  const escape = (s: string) =>
    s
      .replace(/\\/g, "\\\\")
      .replace(/\n/g, "\\n")
      .replace(/,/g, "\\,")
      .replace(/;/g, "\\;");

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//My hawerz//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${toIcsUtc(start)}`,
    `DTEND:${toIcsUtc(end)}`,
    `SUMMARY:${escape(dayTitle(event, day))}`,
    `DESCRIPTION:${escape(dayDescription(event, day))}`,
    `LOCATION:${escape(event.workplaceName)}`,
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
  window.open(url, "_blank", "noopener,noreferrer");
  return true;
}

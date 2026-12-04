import type { HourEvent } from "./hours";
import {
  eventSplit,
  formatDuration,
  formatHoursDecimal,
  summarizeSplit,
} from "./hours";

function pad(n: number, w = 2) {
  return String(n).padStart(w, "0");
}

/** Format as UTC ICS stamp: YYYYMMDDTHHMMSSZ */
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

/** Google Calendar template dates: YYYYMMDDTHHMMSSZ/YYYYMMDDTHHMMSSZ */
export function toGoogleDates(start: Date, end: Date): string {
  return `${toIcsUtc(start)}/${toIcsUtc(end)}`;
}

export function eventTitle(event: HourEvent): string {
  const split = eventSplit(event);
  const weekend =
    split.weekendMs > 0
      ? ` · weekend ${formatDuration(split.weekendMs)}`
      : "";
  return `${event.name} — ${formatDuration(split.totalMs)} (night ${formatDuration(split.nightMs)}${weekend})`;
}

export function eventDescription(event: HourEvent): string {
  const split = eventSplit(event);
  const lines = [
    `Event: ${event.name}`,
    `Workplace: ${event.workplaceName}`,
    "",
    "Hours counted:",
    `  Total: ${formatDuration(split.totalMs)} (${formatHoursDecimal(split.totalMs)} h)`,
    `  Day (6am–10pm): ${formatDuration(split.dayMs)} (${formatHoursDecimal(split.dayMs)} h)`,
    `  Night (10pm–6am): ${formatDuration(split.nightMs)} (${formatHoursDecimal(split.nightMs)} h)`,
    `  Weekday: ${formatDuration(split.weekdayMs)} (${formatHoursDecimal(split.weekdayMs)} h)`,
    `  Weekend: ${formatDuration(split.weekendMs)} (${formatHoursDecimal(split.weekendMs)} h)`,
    "",
    `  Weekday day: ${formatDuration(split.weekdayDayMs)}`,
    `  Weekday night: ${formatDuration(split.weekdayNightMs)}`,
    `  Weekend day: ${formatDuration(split.weekendDayMs)}`,
    `  Weekend night: ${formatDuration(split.weekendNightMs)}`,
    "",
    `Start: ${new Date(event.startedAt).toLocaleString()}`,
    `End: ${event.endedAt ? new Date(event.endedAt).toLocaleString() : "in progress"}`,
    `Source: ${event.source}`,
    "",
    summarizeSplit(split),
  ];
  return lines.join("\n");
}

export function buildGoogleCalendarUrl(event: HourEvent): string | null {
  if (!event.endedAt) return null;
  const start = new Date(event.startedAt);
  const end = new Date(event.endedAt);
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: eventTitle(event),
    dates: toGoogleDates(start, end),
    details: eventDescription(event),
    location: event.workplaceName,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function buildIcsEvent(event: HourEvent): string | null {
  if (!event.endedAt) return null;
  const start = new Date(event.startedAt);
  const end = new Date(event.endedAt);
  const uid = `${event.id}@tony-hours`;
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
    "PRODID:-//Tony Hours//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${toIcsUtc(start)}`,
    `DTEND:${toIcsUtc(end)}`,
    `SUMMARY:${escape(eventTitle(event))}`,
    `DESCRIPTION:${escape(eventDescription(event))}`,
    `LOCATION:${escape(event.workplaceName)}`,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

export function downloadIcs(event: HourEvent): boolean {
  const ics = buildIcsEvent(event);
  if (!ics) return false;
  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const slug = event.name.replace(/\s+/g, "-").toLowerCase().slice(0, 40);
  a.download = `${slug || "event"}-${event.id}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return true;
}

/** Open Google Calendar create dialog for a finished event. */
export function openGoogleCalendar(event: HourEvent): boolean {
  const url = buildGoogleCalendarUrl(event);
  if (!url) return false;
  window.open(url, "_blank", "noopener,noreferrer");
  return true;
}

import type { WorkSession } from "./hours";
import { formatDuration, formatHoursDecimal, sessionSplit } from "./hours";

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

export function sessionTitle(session: WorkSession): string {
  const split = sessionSplit(session);
  return `${session.workplaceName} — ${formatDuration(split.totalMs)} (night ${formatDuration(split.nightMs)})`;
}

export function sessionDescription(session: WorkSession): string {
  const split = sessionSplit(session);
  const lines = [
    `Workplace: ${session.workplaceName}`,
    `Total: ${formatDuration(split.totalMs)} (${formatHoursDecimal(split.totalMs)} h)`,
    `Day hours: ${formatDuration(split.dayMs)} (${formatHoursDecimal(split.dayMs)} h)`,
    `Night hours (10pm–6am): ${formatDuration(split.nightMs)} (${formatHoursDecimal(split.nightMs)} h)`,
    `Clock-in: ${new Date(session.startedAt).toLocaleString()}`,
    `Clock-out: ${session.endedAt ? new Date(session.endedAt).toLocaleString() : "in progress"}`,
    `Source: ${session.source === "geo" ? "location geofence" : "manual"}`,
  ];
  return lines.join("\n");
}

export function buildGoogleCalendarUrl(session: WorkSession): string | null {
  if (!session.endedAt) return null;
  const start = new Date(session.startedAt);
  const end = new Date(session.endedAt);
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: sessionTitle(session),
    dates: toGoogleDates(start, end),
    details: sessionDescription(session),
    location: session.workplaceName,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function buildIcsEvent(session: WorkSession): string | null {
  if (!session.endedAt) return null;
  const start = new Date(session.startedAt);
  const end = new Date(session.endedAt);
  const uid = `${session.id}@tony-hours`;
  const stamp = toIcsUtc(new Date());
  const escape = (s: string) =>
    s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");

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
    `SUMMARY:${escape(sessionTitle(session))}`,
    `DESCRIPTION:${escape(sessionDescription(session))}`,
    `LOCATION:${escape(session.workplaceName)}`,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

export function downloadIcs(session: WorkSession): boolean {
  const ics = buildIcsEvent(session);
  if (!ics) return false;
  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${session.workplaceName.replace(/\s+/g, "-").toLowerCase()}-${session.id}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return true;
}

/** Open Google Calendar create dialog for a finished session. */
export function openGoogleCalendar(session: WorkSession): boolean {
  const url = buildGoogleCalendarUrl(session);
  if (!url) return false;
  window.open(url, "_blank", "noopener,noreferrer");
  return true;
}

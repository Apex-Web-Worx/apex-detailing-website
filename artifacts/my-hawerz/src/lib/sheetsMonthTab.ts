/** Client-side helpers for month+client Google Sheets tabs. */

import { SHEETS_APPEND_SCRIPT_VERSION } from "./invoice";

export type SheetsWriteMode = "created" | "appended" | "updated";

export type MonthTabLine = {
  dateLabel: string;
  description: string;
  hoursLabel: string;
  rate: number | null;
  total: number;
  kind: string;
};

export type MonthTabEventBlock = {
  eventId: string;
  eventName: string;
  lines: MonthTabLine[];
};

export type MonthTabState = {
  tabName: string;
  events: MonthTabEventBlock[];
};

export function isSheetsWriteMode(value: unknown): value is SheetsWriteMode {
  return value === "created" || value === "appended" || value === "updated";
}

/**
 * True when the deployed Apps Script confirmed a month-tab create/append/update.
 * Old replace-the-tab scripts omit mode and stay on version 4.
 */
export function sheetsAppendConfirmed(opts: {
  mode?: unknown;
  scriptVersion?: unknown;
  supportsAppend?: unknown;
}): boolean {
  if (!isSheetsWriteMode(opts.mode)) return false;
  if (opts.supportsAppend === true) return true;
  return (
    typeof opts.scriptVersion === "number" &&
    opts.scriptVersion >= SHEETS_APPEND_SCRIPT_VERSION
  );
}

export function monthTabTotal(events: MonthTabEventBlock[]): number {
  return events.reduce(
    (sum, event) =>
      sum + event.lines.reduce((n, line) => n + (Number(line.total) || 0), 0),
    0,
  );
}

/**
 * In-memory model of the Apps Script month-tab write:
 * first export creates, a new event appends, the same event id updates.
 */
export function applyMonthTabExport(
  existing: MonthTabState | null,
  incoming: {
    tabName: string;
    eventId: string;
    eventName: string;
    lines: MonthTabLine[];
  },
): { mode: SheetsWriteMode; tab: MonthTabState; tabTotal: number } {
  const eventId = incoming.eventId.trim();
  const block: MonthTabEventBlock = {
    eventId,
    eventName: incoming.eventName.trim() || "Event",
    lines: incoming.lines,
  };
  if (!existing) {
    const tab = { tabName: incoming.tabName, events: [block] };
    return { mode: "created", tab, tabTotal: monthTabTotal(tab.events) };
  }
  const events = existing.events.map((event) => ({
    ...event,
    lines: [...event.lines],
  }));
  const idx = events.findIndex((event) => event.eventId === eventId);
  if (idx >= 0) {
    events[idx] = block;
    const tab = { tabName: existing.tabName, events };
    return { mode: "updated", tab, tabTotal: monthTabTotal(tab.events) };
  }
  events.push(block);
  const tab = { tabName: existing.tabName, events };
  return { mode: "appended", tab, tabTotal: monthTabTotal(tab.events) };
}

export function sheetsExportStatusMessage(opts: {
  tabName: string;
  eventName: string;
  mode?: unknown;
  scriptVersion?: unknown;
  supportsAppend?: unknown;
  sheetUrl?: string | null;
  extraTabs?: string[];
}): { text: string; appendConfirmed: boolean } {
  const eventName = opts.eventName.trim() || "this event";
  const tabName = opts.tabName.trim() || "month tab";
  const extra =
    opts.extraTabs && opts.extraTabs.length > 0
      ? ` Also wrote ${opts.extraTabs.map((t) => `“${t}”`).join(", ")}.`
      : "";
  if (
    !sheetsAppendConfirmed({
      mode: opts.mode,
      scriptVersion: opts.scriptVersion,
      supportsAppend: opts.supportsAppend,
    })
  ) {
    return {
      appendConfirmed: false,
      text:
        `Sheets export reached “${tabName}”, but the deployed Apps Script still replaces the whole month tab. ` +
        `Paste the latest hawerz-invoice-sheets.gs and Redeploy the web app (Deploy → Manage deployments → New version), then export again.`,
    };
  }
  const mode = opts.mode as SheetsWriteMode;
  const open = opts.sheetUrl ? " — open sheet" : "";
  if (mode === "created") {
    return {
      appendConfirmed: true,
      text: `Created “${tabName}” and added “${eventName}”${open}.${extra}`,
    };
  }
  if (mode === "updated") {
    return {
      appendConfirmed: true,
      text: `Updated “${eventName}” on “${tabName}”${open}.${extra}`,
    };
  }
  return {
    appendConfirmed: true,
    text: `Added “${eventName}” to “${tabName}”${open}.${extra}`,
  };
}

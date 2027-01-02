import type { Workplace } from "./geo";
import {
  healEventTypes,
  makeDays,
  newDayId,
  normalizeBillingChoices,
  normalizeExtraClocks,
  type EventDay,
  type HourEvent,
} from "./hours";
import {
  DEFAULT_INVOICE_FROM,
  attachLegacyRobbinsWebhook,
  normalizeInvoiceClients,
  ACOLAD_INVOICE_CLIENT,
  ROBBINS_CLIENT_ID,
  ROBBINS_INVOICE_CLIENT,
  ROBBINS_RATE_SCHEDULE,
  seedClientsFromLegacy,
  withDefaultInvoiceFrom,
  type InvoiceClient,
} from "./invoiceClients";
import {
  DEFAULT_INVOICE_LOGO_STYLE,
  normalizeInvoiceLogoStyle,
  type InvoiceLogoStyle,
} from "./invoiceLogo";

export type { InvoiceClient, InvoiceLogoStyle };

export type AppSettings = {
  workplace: Workplace;
  autoAddToCalendar: boolean;
  autoDownloadIcs: boolean;
  /** Auto clock-out after this many hours if you forget (0 = off). */
  autoStopMaxHours: number;
  /** Auto clock-out at midnight (event timezone) for that calendar day. */
  autoStopAtEndOfDay: boolean;
  /**
   * One-shot: old builds defaulted to 12h + midnight and stopped live days alone.
   * After clear, user can turn safety nets back on in Settings.
   */
  legacyAutoStopCleared?: boolean;
  /** Second pass — also clears nets if the first flag was set while limits lingered. */
  legacyAutoStopClearedV3?: boolean;
  /** Elapsed-hour milestones that fire alerts (e.g. 10, 14). */
  hourAlertThresholds: number[];
  /** Phone / browser notification for hour milestones. */
  browserNotifications: boolean;
  /** Optional Telegram Bot API alerts (chat id on-device; token session-only or app secret). */
  telegramAlertsEnabled: boolean;
  /** In-memory / session only — never persisted to localStorage. */
  telegramBotToken: string;
  telegramChatId: string;
  /** Legacy unused field (scrubbed; cloud auth is Cursor identity). */
  cloudSyncKey: string;
  /** Over 10 hour day rate (Tony Robbins: $650). */
  invoiceDayRate: number;
  /** Travel / fly day rate (Tony Robbins: $225). */
  invoiceTravelRate: number;
  /** Under 10 hour day rate (Tony Robbins: $450). */
  invoiceUnder10Rate: number;
  /** Over 14 hour day rate (Tony Robbins: $850). */
  invoiceOver14Rate: number;
  /** Bank / payee line printed on invoices. */
  invoiceAccountInfo: string;
  /** Your name at the top of invoices. */
  invoiceFromName: string;
  /** Your mailing address (multiline OK). */
  invoiceFromAddress: string;
  /** Phone line on Google Sheets / print invoices. */
  invoicePhone: string;
  /** Federal Tax ID line on invoices. */
  invoiceTaxId: string;
  /** BILL TO block (multiline) — mirrors the active saved client. */
  invoiceBillTo: string;
  /** Short client label for sheet tab names (e.g. Tony Robbins). */
  invoiceClientLabel: string;
  /** Saved clients: pick one to fill label + BILL TO. */
  invoiceClients: InvoiceClient[];
  /** Currently selected saved client id (empty = none). */
  invoiceActiveClientId: string;
  /** Next invoice number to stamp on export. */
  invoiceNextNumber: number;
  /**
   * Legacy single Apps Script webhook. Still used as the Tony Robbins
   * fallback when that client has no per-client sheetsWebhook yet.
   */
  invoiceSheetsWebhook: string;
  /** Letterhead: modern cream (default) or dark MG mark. */
  invoiceLogoStyle: InvoiceLogoStyle;
  /**
   * Last Settings edit (ISO). Vault merge prefers the newer stamp so phone
   * and desktop stop overwriting each other’s rates / toggles / chat id.
   */
  settingsAt?: string | null;
};

export type AppState = {
  settings: AppSettings;
  events: HourEvent[];
  activeEventId: string | null;
  activeDayId: string | null;
  /** Event ids removed on any device — blocks sync from resurrecting them. */
  deletedEventIds: Record<string, string>;
};

const KEY = "my-hawerz.v4";
const LEGACY_KEYS = ["my-hawerz.v3", "tony-hours.v2", "tony-hours.v1"];
const LAST_EVENT_KEY = "my-hawerz.last-event";
/** Richer snapshot that sync must not erase — used to restore wiped events. */
const BACKUP_KEY = "my-hawerz.backup.v4";
/** Previous richer snapshot (rolling) — survives one bad overwrite of BACKUP_KEY. */
const BACKUP_PREV_KEY = "my-hawerz.backup.prev.v4";
/** Bot token stays in sessionStorage only — never written to localStorage. */
const TOKEN_SESSION_KEY = "my-hawerz.tg-token";
/** Sync key stays in sessionStorage only — never written to localStorage. */
const SYNC_SESSION_KEY = "my-hawerz.sync-key";

export function stateRichness(state: AppState | null | undefined): number {
  if (!state) return 0;
  let real = 0;
  let timed = 0;
  let days = 0;
  for (const ev of state.events || []) {
    if (ev.id === "ev_destiny") continue;
    real += 1;
    for (const d of ev.days || []) {
      days += 1;
      if (d.startedAt) timed += 1;
    }
  }
  return real * 10_000 + timed * 100 + days * 10;
}

/** Event + day tombstone count — intentional deletes must beat “richer” backups. */
export function tombstoneScore(state: AppState | null | undefined): number {
  if (!state) return 0;
  let n = Object.keys(state.deletedEventIds || {}).length * 1_000;
  for (const ev of state.events || []) {
    n += Object.keys(ev.deletedDayIds || {}).length;
  }
  return n;
}

function readBackupRaw(key: string): AppState | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return migrateRaw(raw);
  } catch {
    return null;
  }
}

export function loadBackupState(): AppState | null {
  const primary = readBackupRaw(BACKUP_KEY);
  const prev = readBackupRaw(BACKUP_PREV_KEY);
  if (!primary) return prev;
  if (!prev) return primary;
  return stateRichness(prev) > stateRichness(primary) ? prev : primary;
}

/** Keep the richest non-empty snapshots so a bad cloud pull can be undone. */
export function saveBackupState(state: AppState): void {
  try {
    const score = stateRichness(state);
    if (score <= 0) return;
    const primary = readBackupRaw(BACKUP_KEY);
    if (primary && stateRichness(primary) > score) {
      // Incoming has fewer days/hours — only keep if intentional deletes grew
      // (day remove / event delete). Otherwise a sparse sync would clobber backup.
      if (tombstoneScore(state) <= tombstoneScore(primary)) return;
    }
    if (primary && stateRichness(primary) > 0 && stateRichness(primary) < score) {
      // Roll the previous good copy aside before upgrading.
      localStorage.setItem(BACKUP_PREV_KEY, JSON.stringify(stateForCloud(primary)));
    } else if (primary && !localStorage.getItem(BACKUP_PREV_KEY)) {
      localStorage.setItem(BACKUP_PREV_KEY, JSON.stringify(stateForCloud(primary)));
    }
    localStorage.setItem(BACKUP_KEY, JSON.stringify(stateForCloud(state)));
  } catch {
    /* ignore quota / private mode */
  }
}

/**
 * Apply live day-delete tombstones onto a backup event so Remove-day cannot be
 * undone by a richer pre-delete backup (stateRichness drops when a day leaves).
 */
function honorDayDeletesOnEvent(
  backupEv: HourEvent,
  liveEv: HourEvent | undefined,
): HourEvent {
  const deletedDayIds = normalizeDeletedEventIds({
    ...(backupEv.deletedDayIds || {}),
    ...(liveEv?.deletedDayIds || {}),
  });
  const byId = new Map<string, EventDay>();
  for (const d of backupEv.days || []) {
    if (deletedDayIds[d.id]) continue;
    byId.set(d.id, d);
  }
  for (const d of liveEv?.days || []) {
    if (deletedDayIds[d.id]) continue;
    if (!byId.has(d.id)) byId.set(d.id, d);
  }
  const days = [...byId.values()];
  let activeDayId = liveEv?.activeDayId ?? backupEv.activeDayId ?? null;
  if (
    activeDayId &&
    (deletedDayIds[activeDayId] || !days.some((d) => d.id === activeDayId))
  ) {
    activeDayId = days[0]?.id ?? null;
  }
  return {
    ...backupEv,
    metaAt: liveEv?.metaAt || backupEv.metaAt || null,
    deletedDayIds,
    days,
    activeDayId,
    projectManagementDeletedAt: pickProjectManagementDeletedAt(
      backupEv.projectManagementDeletedAt,
      liveEv?.projectManagementDeletedAt,
    ),
  };
}

/** Keep a project-management delete if either copy recorded it. */
export function pickProjectManagementDeletedAt(
  a?: string | null,
  b?: string | null,
): string | null {
  const as = typeof a === "string" && a ? a : null;
  const bs = typeof b === "string" && b ? b : null;
  if (as && bs) return Date.parse(as) >= Date.parse(bs) ? as : bs;
  return as || bs;
}

/**
 * Prefer live state; if sync wiped events/hours, fall back to the local backup
 * unless those events (or days) are intentionally tombstoned.
 */
export function restoreFromBackupIfEmptier(state: AppState): AppState {
  const backup = loadBackupState();
  if (!backup || stateRichness(backup) <= 0) return state;
  if (stateRichness(state) >= stateRichness(backup)) return state;

  const deleted = {
    ...(backup.deletedEventIds || {}),
    ...(state.deletedEventIds || {}),
  };
  const liveById = new Map((state.events || []).map((e) => [e.id, e]));
  const liveIds = new Set(liveById.keys());
  const backupEvents = (backup.events || [])
    .filter((e) => !deleted[e.id])
    .map((e) => honorDayDeletesOnEvent(e, liveById.get(e.id)));
  // If every backup event missing from live is tombstoned, honor the wipe.
  const unexplained = backupEvents.filter((e) => !liveIds.has(e.id));
  if (unexplained.length === 0 && state.events.length > 0) {
    // Same events, but backup has richer clocks — keep backup day clocks
    // while applying live day-delete tombstones (Remove this day).
    return {
      ...backup,
      events: backupEvents,
      deletedEventIds: deleted,
      settings: {
        ...backup.settings,
        ...state.settings,
        telegramBotToken: state.settings.telegramBotToken,
        cloudSyncKey: state.settings.cloudSyncKey,
      },
      activeEventId:
        (state.activeEventId &&
          backupEvents.some((e) => e.id === state.activeEventId) &&
          state.activeEventId) ||
        backup.activeEventId ||
        backupEvents[0]?.id ||
        null,
      activeDayId: state.activeDayId,
    };
  }
  if (backupEvents.length === 0) return state;
  return {
    ...state,
    ...backup,
    events: backupEvents,
    deletedEventIds: deleted,
    settings: {
      ...backup.settings,
      ...state.settings,
      telegramBotToken: state.settings.telegramBotToken,
      cloudSyncKey: state.settings.cloudSyncKey,
    },
  };
}

function readSessionToken(): string {
  try {
    return sessionStorage.getItem(TOKEN_SESSION_KEY) || "";
  } catch {
    return "";
  }
}

function writeSessionToken(token: string): void {
  try {
    const t = token.trim();
    if (t) sessionStorage.setItem(TOKEN_SESSION_KEY, t);
    else sessionStorage.removeItem(TOKEN_SESSION_KEY);
  } catch {
    /* private mode */
  }
}

function readSessionSyncKey(): string {
  try {
    return sessionStorage.getItem(SYNC_SESSION_KEY) || "";
  } catch {
    return "";
  }
}

function writeSessionSyncKey(key: string): void {
  try {
    const k = key.trim();
    if (k) sessionStorage.setItem(SYNC_SESSION_KEY, k);
    else sessionStorage.removeItem(SYNC_SESSION_KEY);
  } catch {
    /* private mode */
  }
}

/** Remember which event screen to reopen after leaving the site. */
export function loadLastEventId(): string | null {
  try {
    return localStorage.getItem(LAST_EVENT_KEY);
  } catch {
    return null;
  }
}

export function saveLastEventId(id: string | null): void {
  try {
    if (id) localStorage.setItem(LAST_EVENT_KEY, id);
    else localStorage.removeItem(LAST_EVENT_KEY);
  } catch {
    /* ignore quota / private mode */
  }
}

export const DEFAULT_SETTINGS: AppSettings = {
  workplace: {
    name: "Tony",
    address: "",
    lat: 37.0742,
    lng: -93.2941,
    radiusMeters: 120,
    // Empty → use the phone’s timezone until a city/address is picked.
    timeZone: "",
  },
  autoAddToCalendar: true,
  autoDownloadIcs: false,
  /** 0 = never auto clock-out from max hours (long Destiny days stay live). */
  autoStopMaxHours: 0,
  /** Off by default — midnight used to stop shifts by itself. */
  autoStopAtEndOfDay: false,
  legacyAutoStopCleared: true,
  legacyAutoStopClearedV3: true,
  hourAlertThresholds: [10, 14],
  browserNotifications: true,
  telegramAlertsEnabled: true,
  telegramBotToken: "",
  telegramChatId: "",
  cloudSyncKey: "",
  invoiceDayRate: ROBBINS_RATE_SCHEDULE.over10,
  invoiceTravelRate: ROBBINS_RATE_SCHEDULE.travel,
  invoiceUnder10Rate: ROBBINS_RATE_SCHEDULE.under10,
  invoiceOver14Rate: ROBBINS_RATE_SCHEDULE.over14,
  invoiceAccountInfo: DEFAULT_INVOICE_FROM.accountInfo,
  invoiceFromName: DEFAULT_INVOICE_FROM.fromName,
  invoiceFromAddress: DEFAULT_INVOICE_FROM.fromAddress,
  invoicePhone: DEFAULT_INVOICE_FROM.phone,
  invoiceTaxId: DEFAULT_INVOICE_FROM.taxId,
  invoiceBillTo: ROBBINS_INVOICE_CLIENT.billTo,
  invoiceClientLabel: ROBBINS_INVOICE_CLIENT.label,
  invoiceClients: [ACOLAD_INVOICE_CLIENT, ROBBINS_INVOICE_CLIENT],
  invoiceActiveClientId: ROBBINS_CLIENT_ID,
  invoiceNextNumber: 1,
  invoiceSheetsWebhook: "",
  invoiceLogoStyle: DEFAULT_INVOICE_LOGO_STYLE,
  settingsAt: null,
};

function blankState(): AppState {
  return {
    settings: structuredClone(DEFAULT_SETTINGS),
    events: [],
    activeEventId: null,
    activeDayId: null,
    deletedEventIds: {},
  };
}

function normalizeDeletedEventIds(
  raw: unknown,
): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [id, at] of Object.entries(raw as Record<string, unknown>)) {
    if (!id || id === "ev_destiny") continue;
    if (typeof at === "string" && at) out[id] = at;
    else out[id] = new Date(0).toISOString();
  }
  return out;
}

/**
 * Drop the old hardcoded America/Chicago default when the user never picked
 * a real address — that made clocks look ~1h off for Eastern users.
 */
function normalizeWorkplaceTimeZone(
  w?: { timeZone?: string; address?: string; lat?: number; lng?: number },
): string {
  const tz = (w?.timeZone || "").trim();
  const address = (w?.address || "").trim();
  const stillDefaultPin =
    !address &&
    Math.abs((w?.lat ?? DEFAULT_SETTINGS.workplace.lat) - DEFAULT_SETTINGS.workplace.lat) <
      0.0001 &&
    Math.abs((w?.lng ?? DEFAULT_SETTINGS.workplace.lng) - DEFAULT_SETTINGS.workplace.lng) <
      0.0001;
  if (stillDefaultPin && (tz === "America/Chicago" || !tz)) {
    return "";
  }
  return tz;
}

/**
 * Old auto clock-out wrote source "picked", which sync treated as a real
 * Clock out and killed live timers when the phone opened. Relabel exact
 * legacy 12h cuts (and explicit "auto") so merge keeps running clocks.
 */
function healDaySource(day: EventDay): EventDay {
  if (!day.startedAt || !day.endedAt) return day;
  if (day.source === "auto") return day;
  if (day.source === "manual") return day;
  const start = Date.parse(day.startedAt);
  const end = Date.parse(day.endedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return day;
  }
  const hours = (end - start) / 3_600_000;
  // Legacy default was exactly 12h.
  if (day.source === "picked" && Math.abs(hours - 12) < 0.002) {
    return { ...day, source: "auto" };
  }
  return day;
}

function legacyDayFromFlat(raw: Partial<HourEvent> & Record<string, unknown>): EventDay {
  return healDaySource({
    id: typeof raw.id === "string" ? `day_from_${raw.id}` : newDayId(),
    name: "Day 1",
    calendarDate: null,
    flyIn: false,
    flyOut: false,
    show: false,
    prep: false,
    loadOut: false,
    startedAt: (raw.startedAt as string | null) ?? null,
    endedAt: (raw.endedAt as string | null) ?? null,
    scheduledStartAt: (raw.scheduledStartAt as string | null) ?? null,
    scheduledEndAt: (raw.scheduledEndAt as string | null) ?? null,
    source: ((raw.source as EventDay["source"]) || "manual"),
    calendarSyncedAt: (raw.calendarSyncedAt as string | null) ?? null,
  });
}

function normalizeEvent(raw: Partial<HourEvent> & Record<string, unknown>): HourEvent {
  const deletedDayIds = normalizeDeletedEventIds(
    raw.deletedDayIds as Record<string, string> | undefined,
  );
  let days: EventDay[] = Array.isArray(raw.days)
    ? (raw.days as EventDay[]).map((d, i) =>
        healDaySource({
          id: d.id || newDayId(),
          name: d.name || `Day ${i + 1}`,
          calendarDate: d.calendarDate ?? null,
          flyIn: Boolean(d.flyIn),
          flyOut: Boolean(d.flyOut),
          show: Boolean(d.show),
          prep: Boolean(d.prep),
          loadOut: Boolean(d.loadOut),
          startedAt: d.startedAt ?? null,
          endedAt: d.endedAt ?? null,
          scheduledStartAt: d.scheduledStartAt ?? null,
          scheduledEndAt: d.scheduledEndAt ?? null,
          source: d.source || "manual",
          calendarSyncedAt: d.calendarSyncedAt ?? null,
          alertedHours: Array.isArray(d.alertedHours)
            ? d.alertedHours.filter((h) => typeof h === "number" && h > 0)
            : [],
          alertNonce:
            typeof d.alertNonce === "string" ? d.alertNonce : null,
          invoiceRate:
            typeof d.invoiceRate === "number" && Number.isFinite(d.invoiceRate)
              ? d.invoiceRate
              : null,
          resetAt: typeof d.resetAt === "string" ? d.resetAt : null,
          labelsAt: typeof d.labelsAt === "string" ? d.labelsAt : null,
          holdOpen: Boolean(d.holdOpen),
          clocksAt: typeof d.clocksAt === "string" ? d.clocksAt : null,
          workType:
            d.workType === "virtual" || d.workType === "onsite"
              ? d.workType
              : null,
          payer: d.payer === "acolad" || d.payer === "tony" ? d.payer : null,
          billingChoices: (() => {
            const choices = normalizeBillingChoices(d.billingChoices);
            return choices.length > 1 ? choices : null;
          })(),
          extraClocks: (() => {
            const clocks = normalizeExtraClocks(d.extraClocks);
            return clocks.length > 0 ? clocks : null;
          })(),
        }),
      )
    : [];
  days = days.filter((d) => !deletedDayIds[d.id]);

  // Migrate flat clock fields → single Day 1
  if (days.length === 0 && (raw.startedAt || raw.endedAt || raw.scheduledStartAt)) {
    days = [legacyDayFromFlat(raw)].filter((d) => !deletedDayIds[d.id]);
  }
  if (days.length === 0) {
    days = makeDays(1);
  }

  let activeDayId = (raw.activeDayId as string | null) ?? days[0]?.id ?? null;
  if (activeDayId && (deletedDayIds[activeDayId] || !days.some((d) => d.id === activeDayId))) {
    activeDayId = days[0]?.id ?? null;
  }

  return {
    id: (raw.id as string) || `ev_${Date.now().toString(36)}`,
    name: (raw.name as string) || (raw.workplaceName as string) || "Event",
    workplaceName: (raw.workplaceName as string) || "Workplace",
    workplaceAddress: (raw.workplaceAddress as string | null | undefined) ?? null,
    workplaceLat:
      typeof raw.workplaceLat === "number" ? raw.workplaceLat : null,
    workplaceLng:
      typeof raw.workplaceLng === "number" ? raw.workplaceLng : null,
    workplaceTimeZone:
      (raw.workplaceTimeZone as string | null | undefined) ?? null,
    workplaceRadiusMeters:
      typeof raw.workplaceRadiusMeters === "number"
        ? raw.workplaceRadiusMeters
        : null,
    days,
    rangeStart: (raw.rangeStart as string | null) ?? null,
    rangeEnd: (raw.rangeEnd as string | null) ?? null,
    activeDayId,
    placeholderSyncedAt: (raw.placeholderSyncedAt as string | null) ?? null,
    invoiceExpenses: Array.isArray(raw.invoiceExpenses)
      ? (raw.invoiceExpenses as Array<Record<string, unknown>>)
          .map((e, i) => ({
            id:
              typeof e.id === "string" && e.id
                ? e.id
                : `exp_${i}_${Date.now().toString(36)}`,
            label: typeof e.label === "string" ? e.label : "Expense",
            amount:
              typeof e.amount === "number" && Number.isFinite(e.amount)
                ? e.amount
                : Number(e.amount) || 0,
          }))
          .filter((e) => e.label.trim() || e.amount > 0)
      : [],
    projectManagementDeletedAt:
      typeof raw.projectManagementDeletedAt === "string" &&
      raw.projectManagementDeletedAt
        ? raw.projectManagementDeletedAt
        : null,
    metaAt: typeof raw.metaAt === "string" ? raw.metaAt : null,
    deletedDayIds,
    eventTypes: healEventTypes(raw.eventTypes, days),
    eventTypesAt: typeof raw.eventTypesAt === "string" ? raw.eventTypesAt : null,
  };
}

export function normalizeStatePayload(parsed: {
  settings?: Partial<AppSettings>;
  events?: Array<Partial<HourEvent> & Record<string, unknown>>;
  sessions?: Array<Partial<HourEvent> & Record<string, unknown>>;
  activeEventId?: string | null;
  activeSessionId?: string | null;
  activeDayId?: string | null;
  deletedEventIds?: Record<string, string>;
}): AppState | null {
  try {
    const list = parsed.events ?? parsed.sessions ?? [];
    const deletedEventIds = normalizeDeletedEventIds(parsed.deletedEventIds);
    const events = list
      .map(normalizeEvent)
      .filter((e) => !deletedEventIds[e.id]);
    const rawSettings = { ...(parsed.settings || {}) } as Partial<AppSettings> &
      Record<string, unknown>;
    // Drop removed settings keys from older builds.
    delete rawSettings.enterGraceMinutes;
    delete rawSettings.exitGraceMinutes;
    const hourAlertThresholds = Array.isArray(rawSettings.hourAlertThresholds)
      ? (rawSettings.hourAlertThresholds as number[]).filter(
          (h) => typeof h === "number" && h > 0 && h <= 48,
        )
      : DEFAULT_SETTINGS.hourAlertThresholds;
    let activeEventId = parsed.activeEventId ?? parsed.activeSessionId ?? null;
    if (activeEventId && deletedEventIds[activeEventId]) activeEventId = null;
    if (activeEventId && !events.some((e) => e.id === activeEventId)) {
      activeEventId = events[0]?.id ?? null;
    }
    return {
      settings: {
        ...DEFAULT_SETTINGS,
        ...rawSettings,
        hourAlertThresholds:
          hourAlertThresholds.length > 0
            ? hourAlertThresholds
            : DEFAULT_SETTINGS.hourAlertThresholds,
        // Never load token/sync key from localStorage — session only.
        telegramBotToken: "",
        telegramChatId:
          typeof rawSettings.telegramChatId === "string"
            ? rawSettings.telegramChatId
            : "",
        cloudSyncKey: "",
        // Force safety nets off once more (V3): opening mobile was still
        // hitting leftover max/midnight and sync-killing live clocks.
        ...(() => {
          const clearedV3 = Boolean(rawSettings.legacyAutoStopClearedV3);
          const n =
            typeof rawSettings.autoStopMaxHours === "number" &&
            Number.isFinite(rawSettings.autoStopMaxHours)
              ? Math.max(0, Math.min(24, rawSettings.autoStopMaxHours))
              : DEFAULT_SETTINGS.autoStopMaxHours;
          const end =
            typeof rawSettings.autoStopAtEndOfDay === "boolean"
              ? rawSettings.autoStopAtEndOfDay
              : DEFAULT_SETTINGS.autoStopAtEndOfDay;
          if (!clearedV3) {
            return {
              autoStopMaxHours: 0,
              autoStopAtEndOfDay: false,
              legacyAutoStopCleared: true,
              legacyAutoStopClearedV3: true,
            };
          }
          return {
            autoStopMaxHours: n === 12 ? 0 : n,
            autoStopAtEndOfDay: end,
            legacyAutoStopCleared: true,
            legacyAutoStopClearedV3: true,
          };
        })(),
        invoiceDayRate:
          typeof rawSettings.invoiceDayRate === "number" &&
          Number.isFinite(rawSettings.invoiceDayRate)
            ? Math.max(0, rawSettings.invoiceDayRate)
            : DEFAULT_SETTINGS.invoiceDayRate,
        invoiceTravelRate:
          typeof rawSettings.invoiceTravelRate === "number" &&
          Number.isFinite(rawSettings.invoiceTravelRate)
            ? Math.max(0, rawSettings.invoiceTravelRate)
            : DEFAULT_SETTINGS.invoiceTravelRate,
        invoiceUnder10Rate:
          typeof rawSettings.invoiceUnder10Rate === "number" &&
          Number.isFinite(rawSettings.invoiceUnder10Rate)
            ? Math.max(0, rawSettings.invoiceUnder10Rate)
            : DEFAULT_SETTINGS.invoiceUnder10Rate,
        invoiceOver14Rate:
          typeof rawSettings.invoiceOver14Rate === "number" &&
          Number.isFinite(rawSettings.invoiceOver14Rate)
            ? Math.max(0, rawSettings.invoiceOver14Rate)
            : DEFAULT_SETTINGS.invoiceOver14Rate,
        ...withDefaultInvoiceFrom({
          invoiceAccountInfo:
            typeof rawSettings.invoiceAccountInfo === "string"
              ? rawSettings.invoiceAccountInfo
              : undefined,
          invoiceFromName:
            typeof rawSettings.invoiceFromName === "string"
              ? rawSettings.invoiceFromName
              : undefined,
          invoiceFromAddress:
            typeof rawSettings.invoiceFromAddress === "string"
              ? rawSettings.invoiceFromAddress
              : undefined,
          invoicePhone:
            typeof rawSettings.invoicePhone === "string"
              ? rawSettings.invoicePhone
              : undefined,
          invoiceTaxId:
            typeof rawSettings.invoiceTaxId === "string"
              ? rawSettings.invoiceTaxId
              : undefined,
        }),
        invoiceBillTo:
          typeof rawSettings.invoiceBillTo === "string"
            ? rawSettings.invoiceBillTo
            : DEFAULT_SETTINGS.invoiceBillTo,
        invoiceClientLabel:
          typeof rawSettings.invoiceClientLabel === "string"
            ? rawSettings.invoiceClientLabel
            : DEFAULT_SETTINGS.invoiceClientLabel,
        ...(() => {
          const label =
            typeof rawSettings.invoiceClientLabel === "string"
              ? rawSettings.invoiceClientLabel
              : "";
          const billTo =
            typeof rawSettings.invoiceBillTo === "string"
              ? rawSettings.invoiceBillTo
              : "";
          const legacyHook =
            typeof rawSettings.invoiceSheetsWebhook === "string"
              ? rawSettings.invoiceSheetsWebhook.trim()
              : "";
          const clients = attachLegacyRobbinsWebhook(
            seedClientsFromLegacy({
              clients: normalizeInvoiceClients(rawSettings.invoiceClients),
              label,
              billTo,
            }),
            legacyHook,
          );
          const activeRaw =
            typeof rawSettings.invoiceActiveClientId === "string"
              ? rawSettings.invoiceActiveClientId.trim()
              : "";
          const active =
            activeRaw && clients.some((c) => c.id === activeRaw)
              ? activeRaw
              : clients[0]?.id || "";
          return { invoiceClients: clients, invoiceActiveClientId: active };
        })(),
        invoiceNextNumber:
          typeof rawSettings.invoiceNextNumber === "number" &&
          Number.isFinite(rawSettings.invoiceNextNumber)
            ? Math.max(1, Math.floor(rawSettings.invoiceNextNumber))
            : DEFAULT_SETTINGS.invoiceNextNumber,
        invoiceSheetsWebhook:
          typeof rawSettings.invoiceSheetsWebhook === "string"
            ? rawSettings.invoiceSheetsWebhook.trim()
            : DEFAULT_SETTINGS.invoiceSheetsWebhook,
        invoiceLogoStyle: normalizeInvoiceLogoStyle(
          rawSettings.invoiceLogoStyle,
        ),
        settingsAt:
          typeof rawSettings.settingsAt === "string"
            ? rawSettings.settingsAt
            : null,
        workplace: {
          ...DEFAULT_SETTINGS.workplace,
          ...rawSettings.workplace,
          address:
            (rawSettings.workplace as { address?: string } | undefined)
              ?.address ??
            DEFAULT_SETTINGS.workplace.address ??
            "",
          timeZone: normalizeWorkplaceTimeZone(
            rawSettings.workplace as
              | { timeZone?: string; address?: string; lat?: number; lng?: number }
              | undefined,
          ),
        },
      },
      events,
      activeEventId,
      activeDayId:
        activeEventId === (parsed.activeEventId ?? parsed.activeSessionId)
          ? parsed.activeDayId ?? null
          : null,
      deletedEventIds,
    };
  } catch {
    return null;
  }
}

function migrateRaw(raw: string): AppState | null {
  try {
    return normalizeStatePayload(
      JSON.parse(raw) as {
        settings?: Partial<AppSettings>;
        events?: Array<Partial<HourEvent> & Record<string, unknown>>;
        sessions?: Array<Partial<HourEvent> & Record<string, unknown>>;
        activeEventId?: string | null;
        activeSessionId?: string | null;
        activeDayId?: string | null;
        deletedEventIds?: Record<string, string>;
      },
    );
  } catch {
    return null;
  }
}

/** JSON-safe state for cloud sync (never includes bot token or sync key). */
export function stateForCloud(state: AppState): AppState {
  return {
    ...state,
    settings: {
      ...state.settings,
      telegramBotToken: "",
      cloudSyncKey: "",
    },
  };
}

/** @deprecated Unused — cloud auth is Cursor identity only. */
export function effectiveSyncKey(settings?: AppSettings | null): string {
  return settings?.cloudSyncKey?.trim() || "";
}

function attachSessionSecrets(state: AppState): AppState {
  const token = readSessionToken();
  const syncKey = readSessionSyncKey();
  if (!token && !syncKey) return state;
  return {
    ...state,
    settings: {
      ...state.settings,
      telegramBotToken: token || state.settings.telegramBotToken,
      cloudSyncKey: syncKey || state.settings.cloudSyncKey,
    },
  };
}

/** Pull any legacy token/sync key out of localStorage into sessionStorage. */
function migrateLegacySecretsOutOfDisk(rawJson: string): void {
  try {
    const parsed = JSON.parse(rawJson) as {
      settings?: { telegramBotToken?: string; cloudSyncKey?: string };
    };
    const legacyToken = parsed.settings?.telegramBotToken?.trim();
    if (legacyToken && !readSessionToken()) {
      writeSessionToken(legacyToken);
    }
    const legacySync = parsed.settings?.cloudSyncKey?.trim();
    if (legacySync && !readSessionSyncKey()) {
      writeSessionSyncKey(legacySync);
    }
  } catch {
    /* ignore */
  }
}

export function loadState(): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      migrateLegacySecretsOutOfDisk(raw);
      const migrated = migrateRaw(raw);
      if (migrated) {
        const restored = restoreFromBackupIfEmptier(migrated);
        // Rewrite disk without secrets if an older build left them there.
        saveState(restored);
        return attachSessionSecrets(restored);
      }
    }
    for (const legacy of LEGACY_KEYS) {
      const old = localStorage.getItem(legacy);
      if (!old) continue;
      migrateLegacySecretsOutOfDisk(old);
      const migrated = migrateRaw(old);
      if (migrated) {
        const restored = restoreFromBackupIfEmptier(migrated);
        saveState(restored);
        return attachSessionSecrets(restored);
      }
    }
    const fromBackup = restoreFromBackupIfEmptier(blankState());
    if (stateRichness(fromBackup) > 0) {
      saveState(fromBackup);
      return attachSessionSecrets(fromBackup);
    }
    return attachSessionSecrets(blankState());
  } catch {
    return blankState();
  }
}

export function saveState(state: AppState): void {
  writeSessionToken(state.settings.telegramBotToken || "");
  writeSessionSyncKey(state.settings.cloudSyncKey || "");
  // Persist everything except bot token and sync key.
  const durable: AppState = {
    ...state,
    settings: {
      ...state.settings,
      telegramBotToken: "",
      cloudSyncKey: "",
    },
  };
  localStorage.setItem(KEY, JSON.stringify(durable));
  saveBackupState(durable);
}

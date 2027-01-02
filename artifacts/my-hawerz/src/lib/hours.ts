import type { Workplace } from "./geo";
import { effectiveTimeZone, zonedParts, zonedWallTimeToUtc } from "./tz";

/** Night window: 10:00 PM → 6:00 AM (workplace timezone when set). Weekend = Sat–Sun. */

export const NIGHT_START_HOUR = 22;
export const NIGHT_END_HOUR = 6;
/** Info-only: time past this length on a single day/shift counts as overtime. */
export const OVERTIME_AFTER_HOURS = 8;
export const OVERTIME_AFTER_MS = OVERTIME_AFTER_HOURS * 3_600_000;

export type HourSplit = {
  totalMs: number;
  /** 6:00 AM – 10:00 PM */
  dayMs: number;
  /** 10:00 PM – 6:00 AM */
  nightMs: number;
  /** Saturday + Sunday (any hour) */
  weekendMs: number;
  /** Monday – Friday (any hour) */
  weekdayMs: number;
  weekdayDayMs: number;
  weekdayNightMs: number;
  weekendDayMs: number;
  weekendNightMs: number;
  /**
   * Hours past 8h on each day/shift (info only — still included in total/day/night).
   * Multi-day totals sum each day’s overtime.
   */
  overtimeMs: number;
  /** Portion of total within the first 8h of each day/shift. */
  regularMs: number;
};

export type EventDay = {
  id: string;
  /** e.g. "Day 1" or "Dec 1" */
  name: string;
  /** Calendar date YYYY-MM-DD when created from a range */
  calendarDate?: string | null;
  flyIn?: boolean;
  flyOut?: boolean;
  /** Performance / show day badge. */
  show?: boolean;
  /** Prep day — not virtual-billable. */
  prep?: boolean;
  /** Load-out day — not virtual-billable. */
  loadOut?: boolean;
  startedAt: string | null;
  endedAt: string | null;
  scheduledStartAt?: string | null;
  scheduledEndAt?: string | null;
  /**
   * geo = geofence start; manual/picked = user (or scheduled) intent;
   * auto = max-hours / midnight safety net (must NOT beat a live clock in sync).
   */
  source: "geo" | "manual" | "picked" | "auto";
  calendarSyncedAt?: string | null;
  /** Hour milestones already notified for this running/finished shift. */
  alertedHours?: number[];
  /** One-time code for Telegram Yes/No links (stops forged clock-out links). */
  alertNonce?: string | null;
  /** Optional flat invoice day rate override (USD). */
  invoiceRate?: number | null;
  /**
   * Types this day used. Missing → one type from workType/payer so
   * historical days stay on their old card.
   */
  billingChoices?: DayBillingChoice[] | null;
  /**
   * Extra clocks for additional types on the same day. The primary
   * startedAt/endedAt clock stays on the day's original type.
   */
  extraClocks?: DayExtraClock[] | null;
  /**
   * Set when the user clears a finished day. Sync must prefer this over a
   * stale finished copy from the other device (clear was reverting on reload).
   */
  resetAt?: string | null;
  /**
   * Last time day name or travel/show/prep tags changed. Vault merge uses this
   * so phone↔desktop label edits beat richer clock copies (and toggles off).
   */
  labelsAt?: string | null;
  /**
   * Virtual days always bill to Acolad virtual. Missing / onsite uses the
   * payer: Acolad onsite card, or Tony Robbins tiers for untagged days.
   */
  workType?: "virtual" | "onsite" | null;
  /**
   * Onsite payer. Ignored when workType is virtual. Missing → Tony so
   * historical days keep the existing Robbins invoice.
   */
  payer?: "acolad" | "tony" | null;
  /**
   * After Resume past an auto/scheduled finish: keep the day live until an
   * explicit Clock out — ignore scheduled end / max-hours / midnight nets.
   */
  holdOpen?: boolean;
  /**
   * Last time start/end (or a live clock-in) was saved. Vault merge uses this
   * so a later time edit beats a stale finished copy, including when the
   * start time itself changed.
   */
  clocksAt?: string | null;
};

export type HourEvent = {
  id: string;
  /** e.g. "date with Destiny" */
  name: string;
  /** Short place label used on calendar (usually city) */
  workplaceName: string;
  /** Full address / city chosen when creating the event */
  workplaceAddress?: string | null;
  workplaceLat?: number | null;
  workplaceLng?: number | null;
  /** IANA zone for this event’s clocks; empty → phone zone */
  workplaceTimeZone?: string | null;
  workplaceRadiusMeters?: number | null;
  days: EventDay[];
  /** Inclusive range used to build days */
  rangeStart?: string | null;
  rangeEnd?: string | null;
  /** Which day is selected / being clocked */
  activeDayId?: string | null;
  /** When the all-day planned calendar block was opened/synced */
  placeholderSyncedAt?: string | null;
  /** Extra invoice lines (Uber, meals, etc.). */
  invoiceExpenses?: Array<{ id: string; label: string; amount: number }> | null;
  /**
   * Set when the user removes the automatic $400 project management line.
   * Missing / null keeps the default line. Merge keeps a delete so sync
   * cannot put the line back.
   */
  projectManagementDeletedAt?: string | null;
  /**
   * Last edit to event name / workplace / date range. Merge prefers newer
   * so a rename on phone is not wiped by a stale desktop copy.
   */
  metaAt?: string | null;
  /**
   * Day ids removed from this event — blocks sync from resurrecting them
   * (merge unions days by id otherwise).
   */
  deletedDayIds?: Record<string, string> | null;
  /**
   * Event types the user selected. Missing → types inferred from days.
   * More than one type can be on at once.
   */
  eventTypes?: DayBillingChoice[] | null;
  /** Last event-type edit. Merge prefers the newer stamp. */
  eventTypesAt?: string | null;
};

/** True when deleting the day should ask for confirm (hours or tags). */
export function dayNeedsDeleteConfirm(day: EventDay): boolean {
  if (day.startedAt || day.endedAt) return true;
  if (day.scheduledStartAt || day.scheduledEndAt) return true;
  if (day.flyIn || day.flyOut || day.show || day.prep || day.loadOut) {
    return true;
  }
  if (typeof day.invoiceRate === "number" && Number.isFinite(day.invoiceRate)) {
    return true;
  }
  if (day.workType === "virtual" || day.payer === "acolad") {
    return true;
  }
  if (normalizeBillingChoices(day.billingChoices).length > 1) return true;
  if (normalizeExtraClocks(day.extraClocks).some((row) => row.startedAt)) {
    return true;
  }
  return false;
}

export type DayWorkType = "virtual" | "onsite";
export type DayPayer = "acolad" | "tony";

/** One extra clock for a second type on the same day. */
export type DayExtraClock = {
  choice: DayBillingChoice;
  startedAt: string | null;
  endedAt: string | null;
};

/** Hours for one billing type on a day. Primary uses startedAt/endedAt. */
export type DayBillingSlice = {
  choice: DayBillingChoice;
  startedAt: string | null;
  endedAt: string | null;
  primary: boolean;
};

/** Untagged / historical days stay onsite. */
export function dayWorkType(
  day: Pick<EventDay, "workType">,
): DayWorkType {
  return day.workType === "virtual" ? "virtual" : "onsite";
}

/** Virtual always bills to Acolad; untagged onsite days bill to Tony. */
export function dayInvoicePayer(
  day: Pick<EventDay, "workType" | "payer">,
): DayPayer {
  if (dayWorkType(day) === "virtual") return "acolad";
  return day.payer === "acolad" ? "acolad" : "tony";
}

export function dayBillsToPayer(
  day: Pick<EventDay, "workType" | "payer" | "billingChoices">,
  payer: DayPayer,
): boolean {
  return dayBillingChoices(day).some(
    (choice) => payerForChoice(choice) === payer,
  );
}

/** Visible day-chooser names. Invoice clients and Sheet tabs stay Acolad / Tony Robbins. */
export const VIRTUAL_DAY_LABEL = "virtual A";
export const ONSITE_X_DAY_LABEL = "onsite A";
export const ONSITE_T_DAY_LABEL = "onsite T";

/** Billing choice: virtual A, onsite A, or onsite T. */
export type DayBillingChoice = "virtual" | "onsite-x" | "onsite-t";

export const DAY_BILLING_CHOICES: ReadonlyArray<{
  id: DayBillingChoice;
  label: string;
}> = [
  { id: "onsite-x", label: ONSITE_X_DAY_LABEL },
  { id: "onsite-t", label: ONSITE_T_DAY_LABEL },
  { id: "virtual", label: VIRTUAL_DAY_LABEL },
];

const BILLING_CHOICE_ORDER: readonly DayBillingChoice[] = [
  "onsite-x",
  "onsite-t",
  "virtual",
];

export function isDayBillingChoice(value: unknown): value is DayBillingChoice {
  return value === "virtual" || value === "onsite-x" || value === "onsite-t";
}

/** Unique choices in onsite A, onsite T, virtual A order. */
export function normalizeBillingChoices(
  raw: unknown,
): DayBillingChoice[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<DayBillingChoice>();
  for (const item of raw) {
    if (isDayBillingChoice(item)) seen.add(item);
  }
  return BILLING_CHOICE_ORDER.filter((id) => seen.has(id));
}

export function normalizeExtraClocks(raw: unknown): DayExtraClock[] {
  if (!Array.isArray(raw)) return [];
  const out: DayExtraClock[] = [];
  const seen = new Set<DayBillingChoice>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    if (!isDayBillingChoice(row.choice) || seen.has(row.choice)) continue;
    seen.add(row.choice);
    out.push({
      choice: row.choice,
      startedAt: typeof row.startedAt === "string" ? row.startedAt : null,
      endedAt: typeof row.endedAt === "string" ? row.endedAt : null,
    });
  }
  return out;
}

/**
 * Current day choice. Virtual wins. Untagged onsite days are onsite T
 * so historical Robbins invoices stay unchanged.
 */
export function dayBillingChoice(
  day: Pick<EventDay, "workType" | "payer">,
): DayBillingChoice {
  if (dayWorkType(day) === "virtual") return "virtual";
  return dayInvoicePayer(day) === "acolad" ? "onsite-x" : "onsite-t";
}

/** Tags written when the user taps one of the three day choices. */
export function dayBillingPatch(choice: DayBillingChoice): {
  workType: DayWorkType;
  payer: DayPayer;
} {
  if (choice === "virtual") return { workType: "virtual", payer: "acolad" };
  if (choice === "onsite-x") return { workType: "onsite", payer: "acolad" };
  return { workType: "onsite", payer: "tony" };
}

export function payerForChoice(choice: DayBillingChoice): DayPayer {
  return choice === "onsite-t" ? "tony" : "acolad";
}

/**
 * Types this day used. Historical days without billingChoices stay on
 * their single workType/payer card.
 */
export function dayBillingChoices(
  day: Pick<EventDay, "workType" | "payer" | "billingChoices">,
): DayBillingChoice[] {
  const saved = normalizeBillingChoices(day.billingChoices);
  if (saved.length > 0) return saved;
  return [dayBillingChoice(day)];
}

/** Primary clock type: original workType/payer if still selected. */
export function dayPrimaryChoice(
  day: Pick<EventDay, "workType" | "payer" | "billingChoices">,
): DayBillingChoice {
  const choices = dayBillingChoices(day);
  const historical = dayBillingChoice(day);
  return choices.includes(historical) ? historical : choices[0]!;
}

/**
 * One slice per selected type. The primary clock stays on startedAt/endedAt.
 * Another selected type uses its own saved extra clock when that extra clock
 * has a start, so leftover extra hours are not added on top of the main clock.
 * When that type has no separate saved hours, it counts from the day's start
 * and end on its own rate card.
 */
export function dayBillingSlices(
  day: Pick<
    EventDay,
    | "workType"
    | "payer"
    | "billingChoices"
    | "extraClocks"
    | "startedAt"
    | "endedAt"
  >,
): DayBillingSlice[] {
  const choices = dayBillingChoices(day);
  const primary = dayPrimaryChoice(day);
  const extras = normalizeExtraClocks(day.extraClocks);
  return choices.map((choice) => {
    if (choice === primary) {
      return {
        choice,
        startedAt: day.startedAt ?? null,
        endedAt: day.endedAt ?? null,
        primary: true,
      };
    }
    const extra = extras.find((row) => row.choice === choice);
    if (extra?.startedAt) {
      return {
        choice,
        startedAt: extra.startedAt,
        endedAt: extra.endedAt ?? null,
        primary: false,
      };
    }
    return {
      choice,
      startedAt: day.startedAt ?? null,
      endedAt: day.endedAt ?? null,
      primary: false,
    };
  });
}

/**
 * Write start and end on a day so hours and earnings recount. Works for a
 * today day with no times, a live clock, and a finished/ended day.
 */
export function applySavedDayTimes(
  day: EventDay,
  startIso: string,
  endIso: string,
  clocksAt = new Date().toISOString(),
): EventDay {
  return {
    ...day,
    startedAt: startIso,
    endedAt: endIso,
    scheduledStartAt: null,
    scheduledEndAt: null,
    holdOpen: false,
    source: "picked",
    alertedHours: [],
    resetAt: null,
    clocksAt,
  };
}

/** Day view for one slice so rate cards keep their existing math. */
export function dayForSlice(
  day: EventDay,
  slice: DayBillingSlice,
): EventDay {
  return {
    ...day,
    ...dayBillingPatch(slice.choice),
    startedAt: slice.startedAt,
    endedAt: slice.endedAt,
    billingChoices: [slice.choice],
    extraClocks: null,
    invoiceRate: slice.primary ? day.invoiceRate : null,
  };
}

export function dayHasBillingChoice(
  day: Pick<EventDay, "workType" | "payer" | "billingChoices">,
  choice: DayBillingChoice,
): boolean {
  return dayBillingChoices(day).includes(choice);
}

/**
 * Patch that records every type selected on the day. The main clock stays
 * on the primary type. Saved extra-clock hours are kept, including when a
 * type is turned back off, so a later select can still price those hours.
 */
export function dayChoicesPatch(
  day: EventDay,
  choices: DayBillingChoice[],
): Pick<EventDay, "workType" | "payer" | "billingChoices" | "extraClocks"> {
  const next = normalizeBillingChoices(choices);
  const selected = next.length > 0 ? next : [dayBillingChoice(day)];
  const historical = dayBillingChoice(day);
  const primary = selected.includes(historical) ? historical : selected[0]!;
  const extras = normalizeExtraClocks(day.extraClocks);
  for (const choice of selected) {
    if (choice === primary) continue;
    if (!extras.some((row) => row.choice === choice)) {
      extras.push({ choice, startedAt: null, endedAt: null });
    }
  }
  return {
    ...dayBillingPatch(primary),
    billingChoices: selected.length === 1 ? null : selected,
    extraClocks: extras.length > 0 ? extras : null,
  };
}

/** Billing types used on at least one day in this event. */
export function eventTypesUsedOnDays(
  event: Pick<HourEvent, "days">,
): DayBillingChoice[] {
  const inferred = new Set<DayBillingChoice>();
  for (const day of event.days ?? []) {
    for (const choice of dayBillingChoices(day)) inferred.add(choice);
  }
  return BILLING_CHOICE_ORDER.filter((id) => inferred.has(id));
}

/**
 * Event types shown in the chooser. Saved selection wins; union with types
 * already on days so pre-publish events keep multi-type day toggles.
 */
export function eventBillingChoices(
  event: Pick<HourEvent, "eventTypes" | "days">,
): DayBillingChoice[] {
  const fromDays = eventTypesUsedOnDays(event);
  const saved = normalizeBillingChoices(event.eventTypes);
  const merged = new Set<DayBillingChoice>([...saved, ...fromDays]);
  const ordered = BILLING_CHOICE_ORDER.filter((id) => merged.has(id));
  return ordered.length > 0 ? ordered : ["onsite-t"];
}

/** Union eventTypes with types used on days (for cloud/local heals). */
export function healEventTypes(
  eventTypes: DayBillingChoice[] | null | undefined,
  days: EventDay[],
): DayBillingChoice[] | null {
  const merged = new Set<DayBillingChoice>([
    ...normalizeBillingChoices(eventTypes),
    ...eventTypesUsedOnDays({ days }),
  ]);
  const ordered = BILLING_CHOICE_ORDER.filter((id) => merged.has(id));
  return ordered.length > 0 ? ordered : null;
}

/** Toggle one event type. The last remaining type stays on. */
export function toggleBillingChoice(
  current: DayBillingChoice[],
  id: DayBillingChoice,
): DayBillingChoice[] {
  const selected = normalizeBillingChoices(current);
  if (selected.includes(id)) {
    const next = selected.filter((choice) => choice !== id);
    return next.length > 0 ? next : selected;
  }
  return normalizeBillingChoices([...selected, id]);
}

/** True when any day still has a clock on this type. */
export function eventTypeHasClockedHours(
  event: Pick<HourEvent, "days">,
  choice: DayBillingChoice,
): boolean {
  for (const day of event.days ?? []) {
    for (const slice of dayBillingSlices(day)) {
      if (slice.choice === choice && slice.startedAt) return true;
    }
  }
  return false;
}

export function dayPhase(day: EventDay): "ready" | "running" | "finished" {
  if (!day.startedAt) return "ready";
  if (!day.endedAt) return "running";
  return "finished";
}

/**
 * Earliest auto clock-out for a running day: armed end, max shift length,
 * and/or end of that calendar day in the event timezone.
 */
export function autoStopDeadlineMs(
  day: EventDay,
  event: HourEvent,
  opts: { maxHours: number; endOfDay: boolean },
): { at: number; reason: "scheduled" | "max" | "endOfDay" } | null {
  if (!day.startedAt || day.endedAt) return null;
  // Explicit Resume: stay live past the planned end until Clock out.
  if (day.holdOpen) return null;
  const startMs = new Date(day.startedAt).getTime();
  if (Number.isNaN(startMs)) return null;

  const candidates: Array<{ at: number; reason: "scheduled" | "max" | "endOfDay" }> =
    [];

  if (day.scheduledEndAt) {
    const at = new Date(day.scheduledEndAt).getTime();
    if (!Number.isNaN(at) && at > startMs) {
      candidates.push({ at, reason: "scheduled" });
    }
  }

  if (opts.maxHours > 0) {
    candidates.push({
      at: startMs + opts.maxHours * 3_600_000,
      reason: "max",
    });
  }

  if (opts.endOfDay) {
    const tz = effectiveTimeZone(event.workplaceTimeZone);
    let y: number;
    let m: number;
    let d: number;
    if (day.calendarDate) {
      const [yy, mm, dd] = day.calendarDate.split("-").map(Number);
      y = yy!;
      m = mm! - 1;
      d = dd!;
    } else {
      const p = zonedParts(new Date(day.startedAt), tz);
      y = p.y;
      m = p.m;
      d = p.day;
    }
    // Midnight at the start of the next local day.
    const at = zonedWallTimeToUtc(y, m, d + 1, 0, 0, 0, tz).getTime();
    if (at > startMs) candidates.push({ at, reason: "endOfDay" });
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.at - b.at);
  return candidates[0]!;
}

/** Fire milestone alerts this many ms before the hour mark (10h → 9h59m). */
export const HOUR_ALERT_LEAD_MS = 1 * 60 * 1000;

/**
 * Hour thresholds that are due for alert and not yet alerted.
 * Fires HOUR_ALERT_LEAD_MS early so 10h/14h ping ~1 minute before.
 * Example: thresholds [10, 14] after 9h59m → [10].
 */
export function dueHourAlerts(
  day: EventDay,
  thresholds: number[],
  nowMs = Date.now(),
): number[] {
  if (!day.startedAt || day.endedAt) return [];
  const startMs = new Date(day.startedAt).getTime();
  if (Number.isNaN(startMs) || nowMs < startMs) return [];
  const elapsedH = (nowMs - startMs) / 3_600_000;
  const leadH = HOUR_ALERT_LEAD_MS / 3_600_000;
  const already = new Set(day.alertedHours ?? []);
  return thresholds
    .filter((h) => h > 0 && elapsedH >= h - leadH && !already.has(h))
    .sort((a, b) => a - b);
}

/**
 * Only the day that is currently clocked in — never every calendar day.
 * Prefers activeEventId/activeDayId when that day is live.
 */
export function liveClockTarget(
  events: HourEvent[],
  activeEventId: string | null,
  activeDayId: string | null,
): { event: HourEvent; day: EventDay } | null {
  if (activeEventId && activeDayId) {
    const event = events.find((e) => e.id === activeEventId);
    const day = event?.days.find((d) => d.id === activeDayId);
    if (event && day && dayPhase(day) === "running") {
      return { event, day };
    }
  }

  const running: Array<{ event: HourEvent; day: EventDay }> = [];
  for (const event of events) {
    for (const day of event.days) {
      if (dayPhase(day) === "running") running.push({ event, day });
    }
  }
  // Ambiguous multi-clock state → don't ping every day.
  return running.length === 1 ? running[0]! : null;
}

/** True if any event day is currently clocking. */
export function anyDayRunning(events: HourEvent[]): boolean {
  return events.some((e) => e.days.some((d) => dayPhase(d) === "running"));
}

export function eventPhase(
  event: HourEvent,
): "ready" | "running" | "finished" {
  const days = event.days ?? [];
  if (days.some((d) => dayPhase(d) === "running")) return "running";
  if (days.length > 0 && days.every((d) => dayPhase(d) === "finished")) {
    return "finished";
  }
  return "ready";
}

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;

function isYmd(value: string | null | undefined): value is string {
  return Boolean(value && YMD.test(value));
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** Calendar day YYYY-MM-DD for `now` in the event (or phone) timezone. */
export function ymdInTimeZone(
  now: Date,
  timeZone?: string | null,
): string {
  const p = zonedParts(now, effectiveTimeZone(timeZone));
  return `${p.y}-${pad2(p.m + 1)}-${pad2(p.day)}`;
}

/**
 * Inclusive calendar span for list grouping.
 * Prefers rangeStart/rangeEnd; falls back to day calendarDate values.
 */
export function eventDateSpan(event: HourEvent): {
  start: string | null;
  end: string | null;
} {
  const dayDates = (event.days ?? [])
    .map((d) => d.calendarDate)
    .filter(isYmd)
    .sort();
  const start = isYmd(event.rangeStart) ? event.rangeStart : (dayDates[0] ?? null);
  const end = isYmd(event.rangeEnd)
    ? event.rangeEnd
    : (dayDates[dayDates.length - 1] ?? null);
  return { start, end };
}

/** Create-time proxy: metaAt, then the timestamp encoded in `ev_<base36>_…`. */
export function eventCreatedMs(event: HourEvent): number {
  const meta = Date.parse(event.metaAt || "");
  if (!Number.isNaN(meta)) return meta;
  const m = /^ev_([0-9a-z]+)_/i.exec(event.id || "");
  if (m?.[1]) {
    const n = Number.parseInt(m[1], 36);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 0;
}

/**
 * Ended for the home list:
 * - live clock stays upcoming
 * - every day clocked out, or
 * - last calendar date is before today in the event zone
 */
export function isEventEnded(event: HourEvent, now: Date): boolean {
  if (eventPhase(event) === "running") return false;
  if (eventPhase(event) === "finished") return true;
  const { end } = eventDateSpan(event);
  if (!end) return false;
  return end < ymdInTimeZone(now, event.workplaceTimeZone);
}

function eventEndedMs(event: HourEvent): number {
  let max = 0;
  for (const day of event.days ?? []) {
    const t = Date.parse(day.endedAt || "");
    if (!Number.isNaN(t) && t > max) max = t;
  }
  if (max) return max;
  const end = eventDateSpan(event).end;
  if (end) {
    const t = Date.parse(`${end}T23:59:59.000Z`);
    if (!Number.isNaN(t)) return t;
  }
  return eventCreatedMs(event);
}

function compareUpcoming(a: HourEvent, b: HourEvent): number {
  const aSpan = eventDateSpan(a);
  const bSpan = eventDateSpan(b);
  const aUndated = !aSpan.start;
  const bUndated = !bSpan.start;
  if (aUndated !== bUndated) return aUndated ? -1 : 1;
  if (aUndated && bUndated) return eventCreatedMs(b) - eventCreatedMs(a);
  if (aSpan.start !== bSpan.start) {
    return aSpan.start! < bSpan.start! ? -1 : 1;
  }
  const aRun = eventPhase(a) === "running";
  const bRun = eventPhase(b) === "running";
  if (aRun !== bRun) return aRun ? -1 : 1;
  return eventCreatedMs(b) - eventCreatedMs(a);
}

function compareEnded(a: HourEvent, b: HourEvent): number {
  const aEnd = eventDateSpan(a).end;
  const bEnd = eventDateSpan(b).end;
  if (aEnd && bEnd && aEnd !== bEnd) return aEnd < bEnd ? 1 : -1;
  if (Boolean(aEnd) !== Boolean(bEnd)) return aEnd ? -1 : 1;
  return eventEndedMs(b) - eventEndedMs(a);
}

/**
 * Home list: newly created (no dates yet) first, then soonest upcoming.
 * Ended events are split out of that list.
 */
export function partitionEventsForList(
  events: HourEvent[],
  now: Date,
): { upcoming: HourEvent[]; ended: HourEvent[] } {
  const upcoming: HourEvent[] = [];
  const ended: HourEvent[] = [];
  for (const event of events) {
    if (isEventEnded(event, now)) ended.push(event);
    else upcoming.push(event);
  }
  upcoming.sort(compareUpcoming);
  ended.sort(compareEnded);
  return { upcoming, ended };
}

export function newDayId(): string {
  return `day_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

/** Place chosen when creating an event (city / address + timezone). */
export type EventPlaceInput = {
  name: string;
  address: string;
  lat: number;
  lng: number;
  timeZone: string;
};

/** Resolve geofence + timezone for an event (falls back to global workplace defaults). */
export function workplaceForEvent(
  event: HourEvent,
  fallback: Workplace,
): Workplace {
  const hasCoords =
    typeof event.workplaceLat === "number" &&
    typeof event.workplaceLng === "number" &&
    Number.isFinite(event.workplaceLat) &&
    Number.isFinite(event.workplaceLng);
  return {
    name: event.workplaceName || fallback.name,
    address: event.workplaceAddress ?? (hasCoords ? "" : fallback.address),
    lat: hasCoords ? event.workplaceLat! : fallback.lat,
    lng: hasCoords ? event.workplaceLng! : fallback.lng,
    radiusMeters:
      typeof event.workplaceRadiusMeters === "number" &&
      event.workplaceRadiusMeters > 0
        ? event.workplaceRadiusMeters
        : fallback.radiusMeters,
    timeZone: event.workplaceTimeZone?.trim() || "",
  };
}

function emptyDay(partial: Partial<EventDay> & { name: string }): EventDay {
  return {
    id: partial.id || newDayId(),
    name: partial.name,
    calendarDate: partial.calendarDate ?? null,
    flyIn: partial.flyIn ?? false,
    flyOut: partial.flyOut ?? false,
    show: partial.show ?? false,
    prep: partial.prep ?? false,
    loadOut: partial.loadOut ?? false,
    startedAt: partial.startedAt ?? null,
    endedAt: partial.endedAt ?? null,
    scheduledStartAt: partial.scheduledStartAt ?? null,
    scheduledEndAt: partial.scheduledEndAt ?? null,
    source: partial.source ?? "manual",
    calendarSyncedAt: partial.calendarSyncedAt ?? null,
    alertedHours: Array.isArray(partial.alertedHours)
      ? [...partial.alertedHours]
      : [],
    alertNonce: partial.alertNonce ?? null,
    resetAt: partial.resetAt ?? null,
    labelsAt: partial.labelsAt ?? null,
    holdOpen: partial.holdOpen ?? false,
    clocksAt: partial.clocksAt ?? null,
    workType:
      partial.workType === "virtual" || partial.workType === "onsite"
        ? partial.workType
        : null,
    payer:
      partial.payer === "acolad" || partial.payer === "tony"
        ? partial.payer
        : null,
    billingChoices: (() => {
      const choices = normalizeBillingChoices(partial.billingChoices);
      return choices.length > 1 ? choices : null;
    })(),
    extraClocks: (() => {
      const clocks = normalizeExtraClocks(partial.extraClocks);
      return clocks.length > 0 ? clocks : null;
    })(),
  };
}

export function makeDays(count: number, existing: EventDay[] = []): EventDay[] {
  const n = Math.max(1, Math.min(60, Math.floor(count)));
  const days: EventDay[] = [];
  for (let i = 0; i < n; i++) {
    const prev = existing[i];
    if (prev) {
      days.push(emptyDay({ ...prev, name: prev.name || `Day ${i + 1}` }));
    } else {
      days.push(emptyDay({ name: `Day ${i + 1}` }));
    }
  }
  return days;
}

/** Parse YYYY-MM-DD as local midnight. */
export function parseLocalDate(isoDate: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatLocalDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function formatDayLabel(d: Date, index: number): string {
  const short = d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
  return `Day ${index + 1} · ${short}`;
}

function uniqueSortedDates(dates: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of dates) {
    const iso = (raw || "").trim();
    if (!parseLocalDate(iso) || seen.has(iso)) continue;
    seen.add(iso);
    out.push(iso);
  }
  out.sort();
  return out.slice(0, 90);
}

/**
 * Build one EventDay per listed calendar date (sorted, unique).
 * Gap dates are not filled. Keeps existing day data when the same
 * calendarDate already exists; otherwise reuses undated days in order.
 */
export function makeDaysFromDates(
  dates: string[],
  existing: EventDay[] = [],
): EventDay[] {
  const keys = uniqueSortedDates(dates);
  if (keys.length === 0) return existing.length ? existing : makeDays(1);

  const byDate = new Map(
    existing
      .filter((d) => d.calendarDate)
      .map((d) => [d.calendarDate!, d] as const),
  );
  const undated = existing.filter((d) => !d.calendarDate);
  let undatedIdx = 0;

  return keys.map((key, i) => {
    const cursor = parseLocalDate(key)!;
    const prev = byDate.get(key) || undated[undatedIdx++];
    if (prev) {
      return emptyDay({
        ...prev,
        calendarDate: key,
        name: formatDayLabel(cursor, i),
      });
    }
    return emptyDay({
      name: formatDayLabel(cursor, i),
      calendarDate: key,
    });
  });
}

/**
 * Build one EventDay per calendar date from start→end inclusive.
 * Keeps existing day data when the same calendarDate already exists;
 * otherwise reuses leftover days (no date yet) in order so logged hours stick.
 */
export function makeDaysFromRange(
  startIso: string,
  endIso: string,
  existing: EventDay[] = [],
): EventDay[] {
  const start = parseLocalDate(startIso);
  const end = parseLocalDate(endIso);
  if (!start || !end || end < start) return existing.length ? existing : makeDays(1);

  const dates: string[] = [];
  const cursor = new Date(start.getTime());
  while (cursor.getTime() <= end.getTime() && dates.length < 90) {
    dates.push(formatLocalDate(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return makeDaysFromDates(dates, existing);
}

export function flyTags(day: EventDay): string[] {
  const tags: string[] = [];
  if (day.show) tags.push("SHOW");
  if (day.prep) tags.push("PREP");
  if (day.flyIn) tags.push("FLY IN");
  if (day.flyOut) tags.push("FLY OUT");
  if (day.loadOut) tags.push("LOAD OUT");
  return tags;
}

/** @deprecated use HourEvent */
export type WorkSession = HourEvent;

function emptySplit(): HourSplit {
  return {
    totalMs: 0,
    dayMs: 0,
    nightMs: 0,
    weekendMs: 0,
    weekdayMs: 0,
    weekdayDayMs: 0,
    weekdayNightMs: 0,
    weekendDayMs: 0,
    weekendNightMs: 0,
    overtimeMs: 0,
    regularMs: 0,
  };
}

/** Overtime for one continuous day/shift: anything past 8 hours. */
export function overtimeFromTotal(totalMs: number): {
  overtimeMs: number;
  regularMs: number;
} {
  const total = Math.max(0, totalMs);
  const overtimeMs = Math.max(0, total - OVERTIME_AFTER_MS);
  return { overtimeMs, regularMs: total - overtimeMs };
}

function wallParts(d: Date, timeZone?: string | null) {
  if (timeZone) {
    const p = zonedParts(d, timeZone);
    return { y: p.y, m: p.m, day: p.day, h: p.h, weekday: p.weekday };
  }
  return {
    y: d.getFullYear(),
    m: d.getMonth(),
    day: d.getDate(),
    h: d.getHours(),
    weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getDay()]!,
  };
}

/** True when clock is inside the night band [22:00, 06:00) in zone (or browser local). */
export function isNightHour(date: Date, timeZone?: string | null): boolean {
  const h = wallParts(date, timeZone).h;
  return h >= NIGHT_START_HOUR || h < NIGHT_END_HOUR;
}

/** Saturday or Sunday in zone (or browser local). */
export function isWeekend(date: Date, timeZone?: string | null): boolean {
  const wd = wallParts(date, timeZone).weekday;
  return wd === "Sat" || wd === "Sun";
}

/**
 * Split a continuous interval into day / night / weekend buckets by walking
 * workplace-timezone boundaries (midnight, 6am, 10pm) when `timeZone` is set.
 *
 * Example: Fri 9:00 AM → Sat 1:00 AM
 *   total 16h · day 13h (9am–10pm) · night 3h (10pm–1am)
 *   weekday 15h · weekend 1h (Sat 12am–1am)
 */
export function splitHours(
  start: Date,
  end: Date,
  timeZone?: string | null,
): HourSplit {
  if (end.getTime() <= start.getTime()) return emptySplit();

  let cursor = new Date(start.getTime());
  const acc = emptySplit();

  while (cursor.getTime() < end.getTime()) {
    const night = isNightHour(cursor, timeZone);
    const weekend = isWeekend(cursor, timeZone);
    const nextBoundary = nextSplitBoundary(cursor, timeZone);
    const sliceEnd = Math.min(nextBoundary.getTime(), end.getTime());
    const slice = sliceEnd - cursor.getTime();

    if (night) acc.nightMs += slice;
    else acc.dayMs += slice;

    if (weekend) {
      acc.weekendMs += slice;
      if (night) acc.weekendNightMs += slice;
      else acc.weekendDayMs += slice;
    } else {
      acc.weekdayMs += slice;
      if (night) acc.weekdayNightMs += slice;
      else acc.weekdayDayMs += slice;
    }

    cursor = new Date(sliceEnd);
  }

  acc.totalMs = acc.dayMs + acc.nightMs;
  const ot = overtimeFromTotal(acc.totalMs);
  acc.overtimeMs = ot.overtimeMs;
  acc.regularMs = ot.regularMs;
  return acc;
}

/** Next midnight, 06:00, or 22:00 strictly after `from` in zone (or browser local). */
export function nextSplitBoundary(
  from: Date,
  timeZone?: string | null,
): Date {
  const p = wallParts(from, timeZone);
  const candidates: Date[] = [];

  for (const dayOffset of [0, 1]) {
    for (const hour of [0, NIGHT_END_HOUR, NIGHT_START_HOUR]) {
      const d = timeZone
        ? zonedWallTimeToUtc(p.y, p.m, p.day + dayOffset, hour, 0, 0, timeZone)
        : new Date(p.y, p.m, p.day + dayOffset, hour, 0, 0, 0);
      if (d.getTime() > from.getTime()) candidates.push(d);
    }
  }

  candidates.sort((a, b) => a.getTime() - b.getTime());
  return candidates[0]!;
}

/** @deprecated alias — prefer nextSplitBoundary */
export function nextBandBoundary(from: Date): Date {
  return nextSplitBoundary(from);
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

export function daySplit(
  day: EventDay,
  now = new Date(),
  timeZone?: string | null,
): HourSplit {
  if (!day.startedAt) return emptySplit();
  const start = new Date(day.startedAt);
  const end = day.endedAt ? new Date(day.endedAt) : now;
  return splitHours(start, end, timeZone);
}

/** Combined hours across every type clock on this day. */
export function dayCombinedSplit(
  day: EventDay,
  now = new Date(),
  timeZone?: string | null,
): HourSplit {
  const seen = new Set<string>();
  return dayBillingSlices(day).reduce((acc, slice) => {
    // Fly, prep, and load-out days do not count virtual hours. A leftover
    // virtual extra clock on those days must not inflate the hour total.
    if (
      slice.choice === "virtual" &&
      (day.flyIn || day.flyOut || day.prep || day.loadOut)
    ) {
      return acc;
    }
    // Two types sharing the day's start and end must not double the hours.
    const key = `${slice.startedAt ?? ""}|${slice.endedAt ?? ""}`;
    if (slice.startedAt && seen.has(key)) return acc;
    if (slice.startedAt) seen.add(key);
    return addSplits(
      acc,
      daySplit(dayForSlice(day, slice), now, timeZone),
    );
  }, emptySplit());
}

export function eventSplit(
  event: HourEvent,
  now = new Date(),
  timeZone?: string | null,
): HourSplit {
  const days = event.days ?? [];
  if (days.length === 0) return emptySplit();
  return days.reduce(
    (acc, d) => addSplits(acc, dayCombinedSplit(d, now, timeZone)),
    emptySplit(),
  );
}

/** @deprecated use eventSplit */
export function sessionSplit(session: HourEvent, now = new Date()): HourSplit {
  return eventSplit(session, now);
}

export function sumSplits(
  events: HourEvent[],
  now = new Date(),
  timeZone?: string | null,
): HourSplit {
  return events.reduce(
    (acc, e) => addSplits(acc, eventSplit(e, now, timeZone)),
    emptySplit(),
  );
}

export function addSplits(a: HourSplit, b: HourSplit): HourSplit {
  return {
    totalMs: a.totalMs + b.totalMs,
    dayMs: a.dayMs + b.dayMs,
    nightMs: a.nightMs + b.nightMs,
    weekendMs: a.weekendMs + b.weekendMs,
    weekdayMs: a.weekdayMs + b.weekdayMs,
    weekdayDayMs: a.weekdayDayMs + b.weekdayDayMs,
    weekdayNightMs: a.weekdayNightMs + b.weekdayNightMs,
    weekendDayMs: a.weekendDayMs + b.weekendDayMs,
    weekendNightMs: a.weekendNightMs + b.weekendNightMs,
    overtimeMs: a.overtimeMs + b.overtimeMs,
    regularMs: a.regularMs + b.regularMs,
  };
}

export function newEventId(): string {
  return `ev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/** @deprecated use newEventId */
export function newSessionId(): string {
  return newEventId();
}

export function summarizeSplit(split: HourSplit): string {
  const parts = [
    `Total ${formatDuration(split.totalMs)} (${formatHoursDecimal(split.totalMs)} h)`,
    `Day ${formatDuration(split.dayMs)}`,
    `Night 10pm–6am ${formatDuration(split.nightMs)}`,
  ];
  if (split.weekendMs > 0) {
    parts.push(`Weekend ${formatDuration(split.weekendMs)}`);
  }
  if (split.weekdayMs > 0 && split.weekendMs > 0) {
    parts.push(`Weekday ${formatDuration(split.weekdayMs)}`);
  }
  if (split.overtimeMs > 0) {
    parts.push(
      `Overtime (after ${OVERTIME_AFTER_HOURS}h) ${formatDuration(split.overtimeMs)}`,
    );
  }
  return parts.join(" · ");
}

function dayDateLabel(day: EventDay, timeZone?: string | null): string {
  if (day.calendarDate) {
    const d = parseLocalDate(day.calendarDate);
    if (d) {
      return d.toLocaleDateString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
      });
    }
    return day.calendarDate;
  }
  if (day.startedAt) {
    return new Date(day.startedAt).toLocaleDateString(undefined, {
      timeZone: effectiveTimeZone(timeZone),
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }
  return "No date";
}

/**
 * Plain-text client / ChatGPT report for an event: totals + per-day hours,
 * regular (first 8h/day), OT, night, weekend, and travel (FLY IN / FLY OUT).
 */
export function formatEventClientReport(
  event: HourEvent,
  opts?: { now?: Date; timeZone?: string | null },
): string {
  const now = opts?.now ?? new Date();
  const tz = effectiveTimeZone(
    opts?.timeZone || event.workplaceTimeZone,
  );
  const place =
    event.workplaceAddress?.trim() ||
    event.workplaceName?.trim() ||
    "Workplace";
  const range =
    event.rangeStart && event.rangeEnd
      ? `${event.rangeStart} → ${event.rangeEnd}`
      : null;
  const totals = eventSplit(event, now, tz);
  const workedDays = (event.days ?? []).filter(
    (d) => d.startedAt || dayPhase(d) === "finished",
  );
  const travelIn = (event.days ?? []).filter((d) => d.flyIn);
  const travelOut = (event.days ?? []).filter((d) => d.flyOut);
  const showDays = (event.days ?? []).filter((d) => d.show);
  const prepDays = (event.days ?? []).filter((d) => d.prep);
  const loadOutDays = (event.days ?? []).filter((d) => d.loadOut);

  const lines: string[] = [
    `Event hours report — ${event.name}`,
    `Place: ${place}`,
    `Timezone: ${tz}`,
  ];
  if (range) lines.push(`Dates: ${range}`);
  lines.push(
    "",
    "TOTALS",
    `• Total hours: ${formatDuration(totals.totalMs)} (${formatHoursDecimal(totals.totalMs)} h)`,
    `• Regular (first ${OVERTIME_AFTER_HOURS}h per day, summed): ${formatDuration(totals.regularMs)} (${formatHoursDecimal(totals.regularMs)} h)`,
    `• Overtime (past ${OVERTIME_AFTER_HOURS}h/day): ${formatDuration(totals.overtimeMs)} (${formatHoursDecimal(totals.overtimeMs)} h)`,
    `• Day hours (6am–10pm): ${formatDuration(totals.dayMs)} (${formatHoursDecimal(totals.dayMs)} h)`,
    `• Night hours (10pm–6am): ${formatDuration(totals.nightMs)} (${formatHoursDecimal(totals.nightMs)} h)`,
    `• Weekday hours: ${formatDuration(totals.weekdayMs)} (${formatHoursDecimal(totals.weekdayMs)} h)`,
    `• Weekend hours: ${formatDuration(totals.weekendMs)} (${formatHoursDecimal(totals.weekendMs)} h)`,
  );

  if (
    travelIn.length ||
    travelOut.length ||
    showDays.length ||
    prepDays.length ||
    loadOutDays.length
  ) {
    lines.push("", "DAY TAGS");
    if (showDays.length) {
      lines.push(
        `• Show: ${showDays.map((d) => `${d.name} (${dayDateLabel(d, tz)})`).join("; ")}`,
      );
    }
    if (prepDays.length) {
      lines.push(
        `• Prep: ${prepDays.map((d) => `${d.name} (${dayDateLabel(d, tz)})`).join("; ")}`,
      );
    }
    if (travelIn.length) {
      lines.push(
        `• Fly in: ${travelIn.map((d) => `${d.name} (${dayDateLabel(d, tz)})`).join("; ")}`,
      );
    }
    if (travelOut.length) {
      lines.push(
        `• Fly out: ${travelOut.map((d) => `${d.name} (${dayDateLabel(d, tz)})`).join("; ")}`,
      );
    }
    if (loadOutDays.length) {
      lines.push(
        `• Load out: ${loadOutDays.map((d) => `${d.name} (${dayDateLabel(d, tz)})`).join("; ")}`,
      );
    }
  }

  lines.push("", "BY DAY");
  if (workedDays.length === 0) {
    lines.push("• No clocked days yet.");
  } else {
    for (const day of event.days ?? []) {
      const phase = dayPhase(day);
      if (phase === "ready" && !day.startedAt) {
        const tags = flyTags(day);
        lines.push(
          `• ${day.name} — ${dayDateLabel(day, tz)} — not clocked${
            tags.length ? ` [${tags.join(", ")}]` : ""
          }`,
        );
        continue;
      }
      const split = daySplit(day, now, tz);
      const tags = flyTags(day);
      const tagStr = tags.length ? ` [${tags.join(", ")}]` : "";
      const status =
        phase === "running" ? " (live)" : phase === "finished" ? "" : "";
      lines.push(
        `• ${day.name} — ${dayDateLabel(day, tz)}${tagStr}${status}`,
        `  Total ${formatDuration(split.totalMs)} (${formatHoursDecimal(split.totalMs)} h) · Regular ${formatDuration(split.regularMs)} · OT ${formatDuration(split.overtimeMs)}`,
        `  Day ${formatDuration(split.dayMs)} · Night ${formatDuration(split.nightMs)} · Weekday ${formatDuration(split.weekdayMs)} · Weekend ${formatDuration(split.weekendMs)}`,
      );
    }
  }

  lines.push(
    "",
    "Notes for client / ChatGPT:",
    "- Regular hours = first 8 hours of each continuous day/shift.",
    "- Overtime = time past 8 hours on that same day/shift.",
    "- Night band = 10:00 PM–6:00 AM in the event timezone.",
    "- Weekend = Saturday and Sunday in the event timezone.",
    "- SHOW / PREP / FLY IN / FLY OUT / LOAD OUT mark day tags (prep, fly & load-out skip virtual approx).",
    "",
    "Please turn this into a clear client-facing hours email or invoice note.",
  );

  return lines.join("\n");
}

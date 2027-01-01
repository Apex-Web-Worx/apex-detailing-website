/**
 * Virtual technical support rate card (approx earnings only).
 *
 * Weekday (Mon–Fri, non-holiday):
 *   ≤4h → $200 half day · >4–8h → $400 full day
 *   Beyond 8h → $75/h OT; night (10pm–6am) → $80/h instead of OT (no stacking)
 *
 * Weekend / U.S. federal holiday:
 *   ≤4h → $400 · >4–8h → $800 · beyond 8h → $100/h
 */
import {
  dayBillingChoices,
  dayBillingSlices,
  dayForSlice,
  daySplit,
  OVERTIME_AFTER_MS,
  type EventDay,
  type HourEvent,
  type HourSplit,
} from "./hours";
import { effectiveTimeZone, zonedParts } from "./tz";

export const VIRTUAL_RATES = {
  weekdayHalfDay: 200,
  weekdayFullDay: 400,
  weekdayOtPerHour: 75,
  weekdayNightPerHour: 80,
  weekendHalfDay: 400,
  weekendFullDay: 800,
  weekendOtPerHour: 100,
} as const;

const HOUR_MS = 3_600_000;

function nthWeekdayOfMonth(
  year: number,
  monthIndex: number,
  weekday: number,
  n: number,
): Date {
  const first = new Date(year, monthIndex, 1);
  const firstDow = first.getDay();
  let day = 1 + ((weekday - firstDow + 7) % 7) + (n - 1) * 7;
  return new Date(year, monthIndex, day);
}

function lastWeekdayOfMonth(
  year: number,
  monthIndex: number,
  weekday: number,
): Date {
  const last = new Date(year, monthIndex + 1, 0);
  const lastDow = last.getDay();
  const delta = (lastDow - weekday + 7) % 7;
  return new Date(year, monthIndex, last.getDate() - delta);
}

/** Observed U.S. federal holiday (Sat→Fri, Sun→Mon for fixed dates). */
export function isUsFederalHoliday(date: Date): boolean {
  const y = date.getFullYear();
  const m = date.getMonth();
  const d = date.getDate();
  const dow = date.getDay();

  const observed = (month: number, day: number): boolean => {
    const raw = new Date(y, month, day);
    const rawDow = raw.getDay();
    let obs = raw;
    if (rawDow === 0) obs = new Date(y, month, day + 1);
    else if (rawDow === 6) obs = new Date(y, month, day - 1);
    return obs.getMonth() === m && obs.getDate() === d;
  };

  // New Year's Day
  if (observed(0, 1)) return true;
  // Juneteenth
  if (observed(5, 19)) return true;
  // Independence Day
  if (observed(6, 4)) return true;
  // Veterans Day
  if (observed(10, 11)) return true;
  // Christmas
  if (observed(11, 25)) return true;

  // MLK — 3rd Monday January
  const mlk = nthWeekdayOfMonth(y, 0, 1, 3);
  if (m === mlk.getMonth() && d === mlk.getDate()) return true;
  // Presidents — 3rd Monday February
  const presidents = nthWeekdayOfMonth(y, 1, 1, 3);
  if (m === presidents.getMonth() && d === presidents.getDate()) return true;
  // Memorial — last Monday May
  const memorial = lastWeekdayOfMonth(y, 4, 1);
  if (m === memorial.getMonth() && d === memorial.getDate()) return true;
  // Labor — 1st Monday September
  const labor = nthWeekdayOfMonth(y, 8, 1, 1);
  if (m === labor.getMonth() && d === labor.getDate()) return true;
  // Columbus — 2nd Monday October
  const columbus = nthWeekdayOfMonth(y, 9, 1, 2);
  if (m === columbus.getMonth() && d === columbus.getDate()) return true;
  // Thanksgiving — 4th Thursday November
  const thanks = nthWeekdayOfMonth(y, 10, 4, 4);
  if (m === thanks.getMonth() && d === thanks.getDate()) return true;

  // Also treat Sunday New Year observed Monday already covered via observed().
  void dow;
  return false;
}

function calendarLocalDate(
  day: EventDay,
  timeZone?: string | null,
): Date | null {
  if (day.calendarDate && /^\d{4}-\d{2}-\d{2}$/.test(day.calendarDate)) {
    const [y, mo, d] = day.calendarDate.split("-").map(Number);
    return new Date(y!, mo! - 1, d!, 12, 0, 0, 0);
  }
  if (!day.startedAt) return null;
  const parts = zonedParts(new Date(day.startedAt), effectiveTimeZone(timeZone));
  return new Date(parts.y, parts.m, parts.day, 12, 0, 0, 0);
}

export function isVirtualPremiumDay(
  day: EventDay,
  timeZone?: string | null,
): boolean {
  const local = calendarLocalDate(day, timeZone);
  if (!local) return false;
  const dow = local.getDay();
  if (dow === 0 || dow === 6) return true;
  return isUsFederalHoliday(local);
}

/**
 * Weekday: first 8h as half/full block; OT hours at $75, night OT at $80
 * (night replaces OT; premiums do not stack onto the block).
 */
function weekdayVirtualPay(split: HourSplit): number {
  const total = split.totalMs;
  if (total <= 0) return 0;
  const baseMs = Math.min(total, OVERTIME_AFTER_MS);
  const baseHours = baseMs / HOUR_MS;
  const base =
    baseHours <= 4
      ? VIRTUAL_RATES.weekdayHalfDay
      : VIRTUAL_RATES.weekdayFullDay;

  const otMs = Math.max(0, total - OVERTIME_AFTER_MS);
  if (otMs <= 0) return base;

  const dayMs = split.dayMs;
  const nightMs = split.nightMs;
  const dayInBase = Math.min(dayMs, OVERTIME_AFTER_MS);
  const nightInBase = Math.min(nightMs, OVERTIME_AFTER_MS - dayInBase);
  const dayInOt = Math.max(0, dayMs - dayInBase);
  const nightInOt = Math.max(0, nightMs - nightInBase);

  const otPay =
    (dayInOt / HOUR_MS) * VIRTUAL_RATES.weekdayOtPerHour +
    (nightInOt / HOUR_MS) * VIRTUAL_RATES.weekdayNightPerHour;
  return base + otPay;
}

/** Weekend / holiday: half/full block + $100/h beyond 8. */
function weekendVirtualPay(totalMs: number): number {
  if (totalMs <= 0) return 0;
  const baseMs = Math.min(totalMs, OVERTIME_AFTER_MS);
  const baseHours = baseMs / HOUR_MS;
  const base =
    baseHours <= 4
      ? VIRTUAL_RATES.weekendHalfDay
      : VIRTUAL_RATES.weekendFullDay;
  const otMs = Math.max(0, totalMs - OVERTIME_AFTER_MS);
  if (otMs <= 0) return base;
  return base + (otMs / HOUR_MS) * VIRTUAL_RATES.weekendOtPerHour;
}

/** True when this day view is a virtual A slice, not an onsite clock. */
export function dayCountsAsVirtual(day: EventDay): boolean {
  const saved = Array.isArray(day.billingChoices) ? day.billingChoices : [];
  if (saved.length > 1) return false;
  if (saved.length === 1) return saved[0] === "virtual";
  return dayBillingChoices(day).includes("virtual");
}

/** Virtual approx $ for one clocked day. */
export function estimateVirtualDayEarnings(
  day: EventDay,
  opts: { now?: Date; timeZone?: string | null } = {},
): number {
  // Onsite clocks never use the virtual card, even if hours were logged.
  if (!dayCountsAsVirtual(day)) return 0;
  // Travel / logistics / prep days are not on the virtual rate card.
  if (day.flyIn || day.flyOut || day.loadOut || day.prep) return 0;
  if (!day.startedAt) return 0;
  const now = opts.now ?? new Date();
  const tz = opts.timeZone;
  const split = daySplit(day, now, tz);
  if (split.totalMs <= 0) return 0;
  if (isVirtualPremiumDay(day, tz)) {
    return Math.round(weekendVirtualPay(split.totalMs) * 100) / 100;
  }
  return Math.round(weekdayVirtualPay(split) * 100) / 100;
}

/**
 * Virtual day $ matching the day row: a saved invoiceRate wins when the
 * virtual slice has a clock; otherwise the virtual rate card.
 */
export function estimateVirtualSliceEarnings(
  day: EventDay,
  opts: { now?: Date; timeZone?: string | null } = {},
): number {
  if (typeof day.invoiceRate === "number" && day.invoiceRate >= 0) {
    return day.startedAt ? day.invoiceRate : 0;
  }
  return estimateVirtualDayEarnings(day, opts);
}

/** Sum of virtual approx across virtual slices only. Onsite hours are excluded. */
export function estimateVirtualEventEarnings(
  event: HourEvent,
  opts: { now?: Date; timeZone?: string | null } = {},
): { total: number; currency: string } {
  const tz = opts.timeZone ?? event.workplaceTimeZone;
  let total = 0;
  for (const day of event.days || []) {
    for (const slice of dayBillingSlices(day)) {
      if (slice.choice !== "virtual") continue;
      total += estimateVirtualSliceEarnings(dayForSlice(day, slice), {
        now: opts.now,
        timeZone: tz,
      });
    }
  }
  return { total: Math.round(total * 100) / 100, currency: "USD" };
}

/** Hours on the virtual slice(s) of this day. */
export function virtualSliceHoursMs(
  day: EventDay,
  opts: { now?: Date; timeZone?: string | null } = {},
): number {
  const now = opts.now ?? new Date();
  let total = 0;
  for (const slice of dayBillingSlices(day)) {
    if (slice.choice !== "virtual") continue;
    total += daySplit(dayForSlice(day, slice), now, opts.timeZone).totalMs;
  }
  return total;
}

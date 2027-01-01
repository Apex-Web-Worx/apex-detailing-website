/**
 * Acolad onsite rate card (onsite days billed to Acolad only).
 *
 * Onsite work (full-day rate applies once onsite; hours under 8 are not prorated):
 *   Weekday Mon–Fri: $500 / 8h, then $100/h OT. Night 10:00 PM–6:00 AM is $100/h
 *   and replaces OT when both apply.
 *   Weekend / U.S. federal holiday (incl. observed): $1,000 / 8h, then $100/h OT.
 *
 * Travel-only fly-in / fly-out with no onsite work:
 *   Weekday up to 8h $250 · over 8 to 12h $375 · over 12h $500
 *   Weekend / holiday up to 8h $500
 *
 * Work + travel same day uses the onsite work card on combined hours.
 */
import {
  dayHasBillingChoice,
  daySplit,
  OVERTIME_AFTER_MS,
  type EventDay,
  type HourSplit,
} from "./hours";
import { isVirtualPremiumDay } from "./virtualRates";

export const ACOLAD_ONSITE_RATES = {
  weekdayFullDay: 500,
  weekdayOtPerHour: 100,
  weekdayNightPerHour: 100,
  weekendFullDay: 1000,
  weekendOtPerHour: 100,
  weekdayTravelUpTo8: 250,
  weekdayTravelOver8To12: 375,
  weekdayTravelOver12: 500,
  weekendTravelUpTo8: 500,
} as const;

const HOUR_MS = 3_600_000;

function roundMoney(amount: number): number {
  return Math.round(amount * 100) / 100;
}

/** True when this onsite day is billed to Acolad (not virtual, not Tony). */
export function isAcoladOnsiteDay(day: EventDay): boolean {
  const saved = Array.isArray(day.billingChoices) ? day.billingChoices : [];
  // Mixed unsliced days keep hours on the primary clock. Only a slice
  // (or a single-type day) may use the Acolad onsite card.
  if (saved.length > 1) return false;
  if (saved.length === 1) return saved[0] === "onsite-x";
  return dayHasBillingChoice(day, "onsite-x");
}

/**
 * Fly-in / fly-out with no onsite work tags. Clocked hours on these days
 * are treated as travel duration (the app has no separate travel-hours field).
 * Show / prep / load-out count as onsite work, so those fly days use work rates.
 */
export function isAcoladTravelOnlyDay(day: EventDay): boolean {
  if (!isAcoladOnsiteDay(day)) return false;
  if (!(day.flyIn || day.flyOut)) return false;
  if (day.show || day.prep || day.loadOut) return false;
  return true;
}

function hasOnsiteWorkSignal(day: EventDay, split: HourSplit): boolean {
  if (day.show || day.prep || day.loadOut) return true;
  if (day.flyIn || day.flyOut) return false;
  return split.totalMs > 0;
}

/**
 * Weekday work: full-day $500 once onsite, then OT / night beyond 8h.
 * Night replaces OT; the two do not stack. Fractional hours are kept.
 */
export function weekdayAcoladOnsiteWorkPay(split: HourSplit): number {
  if (split.totalMs <= 0) return 0;
  const base = ACOLAD_ONSITE_RATES.weekdayFullDay;
  const otMs = Math.max(0, split.totalMs - OVERTIME_AFTER_MS);
  if (otMs <= 0) return base;

  const dayMs = split.dayMs;
  const nightMs = split.nightMs;
  const dayInBase = Math.min(dayMs, OVERTIME_AFTER_MS);
  const nightInBase = Math.min(nightMs, OVERTIME_AFTER_MS - dayInBase);
  const dayInOt = Math.max(0, dayMs - dayInBase);
  const nightInOt = Math.max(0, nightMs - nightInBase);

  const otPay =
    (dayInOt / HOUR_MS) * ACOLAD_ONSITE_RATES.weekdayOtPerHour +
    (nightInOt / HOUR_MS) * ACOLAD_ONSITE_RATES.weekdayNightPerHour;
  return base + otPay;
}

/** Weekend / holiday work: $1,000 once onsite, then $100/h beyond 8. */
export function weekendAcoladOnsiteWorkPay(totalMs: number): number {
  if (totalMs <= 0) return 0;
  const otMs = Math.max(0, totalMs - OVERTIME_AFTER_MS);
  return (
    ACOLAD_ONSITE_RATES.weekendFullDay +
    (otMs / HOUR_MS) * ACOLAD_ONSITE_RATES.weekendOtPerHour
  );
}

/**
 * Travel-only bands from logged hours.
 * The cropped sheet did not show a weekend/holiday travel row beyond 8 hours,
 * so weekend/holiday travel stays at the $500 up-to-8 rate even when longer.
 */
export function acoladTravelOnlyRate(
  hours: number,
  premiumDay: boolean,
): number {
  if (premiumDay) {
    return ACOLAD_ONSITE_RATES.weekendTravelUpTo8;
  }
  if (hours > 12) return ACOLAD_ONSITE_RATES.weekdayTravelOver12;
  if (hours > 8) return ACOLAD_ONSITE_RATES.weekdayTravelOver8To12;
  return ACOLAD_ONSITE_RATES.weekdayTravelUpTo8;
}

/** Acolad onsite $ for one day, including travel-only fly days. */
export function estimateAcoladOnsiteDayEarnings(
  day: EventDay,
  opts: { now?: Date; timeZone?: string | null } = {},
): number {
  if (!isAcoladOnsiteDay(day)) return 0;
  if (typeof day.invoiceRate === "number" && day.invoiceRate >= 0) {
    if (isAcoladTravelOnlyDay(day) || day.startedAt || day.show || day.prep || day.loadOut) {
      return day.invoiceRate;
    }
    return 0;
  }

  const now = opts.now ?? new Date();
  const tz = opts.timeZone;
  const premium = isVirtualPremiumDay(day, tz);
  const split = daySplit(day, now, tz);

  if (isAcoladTravelOnlyDay(day)) {
    const hours = split.totalMs / HOUR_MS;
    return acoladTravelOnlyRate(hours, premium);
  }

  if (!hasOnsiteWorkSignal(day, split) && split.totalMs <= 0) return 0;

  // Work + travel same day, or a regular onsite day: bill the work card
  // on combined hours. Full-day applies once onsite even under 8h.
  const workMs = split.totalMs;
  if (workMs <= 0) {
    // Show / prep / load-out with no clock still counts as onsite work.
    return premium
      ? ACOLAD_ONSITE_RATES.weekendFullDay
      : ACOLAD_ONSITE_RATES.weekdayFullDay;
  }
  if (premium) return roundMoney(weekendAcoladOnsiteWorkPay(workMs));
  return roundMoney(weekdayAcoladOnsiteWorkPay(split));
}

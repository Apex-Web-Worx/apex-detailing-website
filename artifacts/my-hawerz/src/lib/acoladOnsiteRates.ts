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
 * Show + fly-in / fly-out bills the work card and one travel charge.
 * Prep or load-out plus flying stays on the work card only.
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
 * Show / prep / load-out count as onsite work, so those fly days are not
 * travel-only. Show plus flying also adds one travel charge on top of work.
 */
export function isAcoladTravelOnlyDay(day: EventDay): boolean {
  if (!isAcoladOnsiteDay(day)) return false;
  if (!(day.flyIn || day.flyOut)) return false;
  if (day.show || day.prep || day.loadOut) return false;
  return true;
}

/** Show plus fly-in or fly-out: bill work and one travel charge for the day. */
export function isAcoladShowAndFlyDay(day: EventDay): boolean {
  if (!isAcoladOnsiteDay(day)) return false;
  if (!day.show) return false;
  return Boolean(day.flyIn || day.flyOut);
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

export type AcoladOnsiteDayPayParts = {
  work: number;
  travel: number;
  total: number;
};

function acoladTravelPayForDay(split: HourSplit, premium: boolean): number {
  return acoladTravelOnlyRate(split.totalMs / HOUR_MS, premium);
}

function acoladWorkPayForDay(
  day: EventDay,
  split: HourSplit,
  premium: boolean,
): number {
  if (!hasOnsiteWorkSignal(day, split) && split.totalMs <= 0) return 0;
  // Regular onsite, show, prep, or load-out: bill the work card.
  // Full-day applies once onsite even under 8h.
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

/**
 * Work and travel amounts for one Acolad onsite day.
 * A per-day invoiceRate override replaces the calculated total as one amount.
 */
export function acoladOnsiteDayPayParts(
  day: EventDay,
  opts: { now?: Date; timeZone?: string | null } = {},
): AcoladOnsiteDayPayParts {
  if (!isAcoladOnsiteDay(day)) return { work: 0, travel: 0, total: 0 };
  if (typeof day.invoiceRate === "number" && day.invoiceRate >= 0) {
    if (
      isAcoladTravelOnlyDay(day) ||
      day.startedAt ||
      day.show ||
      day.prep ||
      day.loadOut
    ) {
      const amount = day.invoiceRate;
      if (isAcoladTravelOnlyDay(day)) {
        return { work: 0, travel: amount, total: amount };
      }
      return { work: amount, travel: 0, total: amount };
    }
    return { work: 0, travel: 0, total: 0 };
  }

  const now = opts.now ?? new Date();
  const tz = opts.timeZone;
  const premium = isVirtualPremiumDay(day, tz);
  const split = daySplit(day, now, tz);

  if (isAcoladTravelOnlyDay(day)) {
    const travel = acoladTravelPayForDay(split, premium);
    return { work: 0, travel, total: travel };
  }

  const work = acoladWorkPayForDay(day, split, premium);
  const travel = isAcoladShowAndFlyDay(day)
    ? acoladTravelPayForDay(split, premium)
    : 0;
  return { work, travel, total: roundMoney(work + travel) };
}

/** Acolad onsite $ for one day, including travel-only fly days. */
export function estimateAcoladOnsiteDayEarnings(
  day: EventDay,
  opts: { now?: Date; timeZone?: string | null } = {},
): number {
  return acoladOnsiteDayPayParts(day, opts).total;
}

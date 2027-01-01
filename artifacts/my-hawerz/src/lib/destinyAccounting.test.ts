import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DESTINY_DEMO_EVENT_ID,
  DESTINY_EVENT_ID,
  isLegacyDestinyAccountingEvent,
  type EventDay,
  type HourEvent,
} from "./hours.ts";
import {
  buildInvoiceDoc,
  estimateDayEarnings,
  estimateEventEarnings,
  estimateTonyOnsiteEventEarnings,
} from "./invoice.ts";
import {
  estimateVirtualApproxForEvent,
  estimateVirtualDayEarnings,
  estimateVirtualEventEarnings,
  VIRTUAL_RATES,
} from "./virtualRates.ts";

const TZ = "America/New_York";
const RATES = {
  dayRate: 650,
  travelRate: 225,
  under10Rate: 450,
  over10Rate: 650,
  over14Rate: 850,
};

function day(partial: Partial<EventDay> & { id: string }): EventDay {
  return {
    name: partial.name || "Day",
    calendarDate: partial.calendarDate ?? null,
    flyIn: false,
    flyOut: false,
    show: false,
    prep: false,
    loadOut: false,
    startedAt: partial.startedAt ?? null,
    endedAt: partial.endedAt ?? null,
    source: "manual",
    ...partial,
  };
}

function event(
  partial: Partial<HourEvent> & { id: string; name: string; days: EventDay[] },
): HourEvent {
  return {
    workplaceName: "Venue",
    workplaceTimeZone: TZ,
    rangeStart: partial.days[0]?.calendarDate ?? null,
    rangeEnd: partial.days.at(-1)?.calendarDate ?? null,
    ...partial,
  };
}

const untaggedWeekday = day({
  id: "d1",
  calendarDate: "2026-12-02",
  startedAt: "2026-12-02T14:00:00.000Z",
  endedAt: "2026-12-02T20:00:00.000Z",
});

describe("Date with Destiny accounting matcher", () => {
  it("keeps the demo seed on the current split", () => {
    assert.equal(
      isLegacyDestinyAccountingEvent({
        id: DESTINY_DEMO_EVENT_ID,
        name: "date with Destiny",
      }),
      false,
    );
  });

  it("matches the real Destiny event id and Destiny names", () => {
    assert.equal(
      isLegacyDestinyAccountingEvent({
        id: DESTINY_EVENT_ID,
        name: "Week 1",
      }),
      true,
    );
    assert.equal(
      isLegacyDestinyAccountingEvent({
        id: "ev_other",
        name: "date with Destiny",
      }),
      true,
    );
    assert.equal(
      isLegacyDestinyAccountingEvent({ id: "ev_other", name: "January job" }),
      false,
    );
  });
});

describe("Date with Destiny restores prior dollar counting", () => {
  const now = new Date("2026-12-03T12:00:00.000Z");
  const destiny = event({
    id: DESTINY_EVENT_ID,
    name: "date with Destiny",
    days: [untaggedWeekday],
  });
  const other = event({
    id: "ev_other",
    name: "January job",
    days: [untaggedWeekday],
  });

  it("counts Virtual approx on untagged Destiny days again", () => {
    const virtualDay = estimateVirtualDayEarnings(untaggedWeekday, {
      now,
      timeZone: TZ,
    });
    assert.equal(virtualDay, VIRTUAL_RATES.weekdayFullDay);
    assert.equal(
      estimateVirtualEventEarnings(destiny, { now, timeZone: TZ }).total,
      0,
    );
    assert.equal(
      estimateVirtualApproxForEvent(destiny, { now, timeZone: TZ }).total,
      VIRTUAL_RATES.weekdayFullDay,
    );
    assert.equal(
      estimateVirtualApproxForEvent(other, { now, timeZone: TZ }).total,
      0,
    );
  });

  it("shows Destiny Approx as the older combined total", () => {
    const combined = estimateEventEarnings(destiny, RATES, {
      now,
      timeZone: TZ,
    });
    const tonyOnly = estimateTonyOnsiteEventEarnings(destiny, RATES, {
      now,
      timeZone: TZ,
    });
    assert.equal(combined.total, 450);
    assert.equal(tonyOnly.total, 450);
    assert.equal(
      estimateDayEarnings(untaggedWeekday, RATES, {
        now,
        timeZone: TZ,
        event: destiny,
      }),
      450,
    );
  });

  it("bills Destiny Acolad-tagged onsite days on the older Tony card", () => {
    const acoladOnsite = day({
      ...untaggedWeekday,
      id: "d_ax",
      workType: "onsite",
      payer: "acolad",
    });
    const ev = event({
      id: DESTINY_EVENT_ID,
      name: "date with Destiny",
      days: [acoladOnsite],
    });
    assert.equal(
      estimateDayEarnings(acoladOnsite, RATES, {
        now,
        timeZone: TZ,
        event: ev,
      }),
      450,
    );
    const doc = buildInvoiceDoc(
      ev,
      RATES,
      { accountInfo: "", clientLabel: "Acolad" },
      { now, timeZone: TZ, payer: "acolad" },
    );
    assert.equal(doc.grandTotal, 450);
  });

  it("leaves other events on the current Acolad onsite card", () => {
    const acoladOnsite = day({
      ...untaggedWeekday,
      id: "d_ax",
      workType: "onsite",
      payer: "acolad",
    });
    assert.equal(
      estimateDayEarnings(acoladOnsite, RATES, {
        now,
        timeZone: TZ,
        event: other,
      }),
      500,
    );
  });
});

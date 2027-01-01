import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EventDay, HourEvent } from "./hours.ts";
import {
  buildInvoiceDoc,
  estimateAcoladOnsiteEventEarnings,
  estimateDayChoiceEarnings,
  estimateEventChoiceEarnings,
  estimateTonyOnsiteEventEarnings,
} from "./invoice.ts";
import {
  estimateVirtualDayEarnings,
  estimateVirtualEventEarnings,
} from "./virtualRates.ts";

const TZ = "America/New_York";
const RATES = {
  dayRate: 650,
  travelRate: 225,
  under10Rate: 450,
  over10Rate: 650,
  over14Rate: 850,
  currency: "USD",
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
    workType: "onsite",
    payer: "tony",
    ...partial,
  };
}

function eventWith(
  days: EventDay[],
  extra: Partial<HourEvent> = {},
): HourEvent {
  return {
    id: "ev_daily",
    name: "Daily count",
    workplaceName: "Venue",
    workplaceTimeZone: TZ,
    rangeStart: days[0]?.calendarDate ?? null,
    rangeEnd: days.at(-1)?.calendarDate ?? null,
    days,
    ...extra,
  };
}

describe("daily virtual and onsite earnings", () => {
  const now = new Date("2027-01-16T12:00:00.000Z");
  const opts = { now, timeZone: TZ };

  const virtualMon = day({
    id: "v_mon",
    name: "Virtual Mon",
    calendarDate: "2027-01-04",
    workType: "virtual",
    payer: "acolad",
    startedAt: "2027-01-04T14:00:00.000Z",
    endedAt: "2027-01-04T20:00:00.000Z",
  });
  const virtualTue = day({
    id: "v_tue",
    name: "Virtual Tue",
    calendarDate: "2027-01-05",
    workType: "virtual",
    payer: "acolad",
    startedAt: "2027-01-05T14:00:00.000Z",
    endedAt: "2027-01-05T17:00:00.000Z",
  });
  const tonyWed = day({
    id: "t_wed",
    name: "Onsite T Wed",
    calendarDate: "2027-01-06",
    payer: "tony",
    startedAt: "2027-01-06T14:00:00.000Z",
    endedAt: "2027-01-06T20:00:00.000Z",
  });
  const acoladThu = day({
    id: "a_thu",
    name: "Onsite A Thu",
    calendarDate: "2027-01-07",
    payer: "acolad",
    startedAt: "2027-01-07T14:00:00.000Z",
    endedAt: "2027-01-07T20:00:00.000Z",
  });
  const virtualFly = day({
    id: "v_fly",
    name: "Virtual fly",
    calendarDate: "2027-01-08",
    workType: "virtual",
    payer: "acolad",
    flyIn: true,
    startedAt: "2027-01-08T14:00:00.000Z",
    endedAt: "2027-01-08T20:00:00.000Z",
  });

  const event = eventWith(
    [virtualMon, virtualTue, tonyWed, acoladThu, virtualFly],
    {
      invoiceExpenses: [{ id: "exp1", label: "Ride", amount: 102.62 }],
    },
  );

  it("each day amount matches that day's rate card", () => {
    assert.equal(
      estimateDayChoiceEarnings(virtualMon, "virtual", RATES, opts).total,
      400,
    );
    assert.equal(
      estimateDayChoiceEarnings(virtualTue, "virtual", RATES, opts).total,
      200,
    );
    assert.equal(
      estimateDayChoiceEarnings(tonyWed, "onsite-t", RATES, opts).total,
      450,
    );
    assert.equal(
      estimateDayChoiceEarnings(acoladThu, "onsite-x", RATES, opts).total,
      500,
    );
    assert.equal(
      estimateDayChoiceEarnings(virtualFly, "virtual", RATES, opts).total,
      0,
    );
    assert.equal(
      estimateVirtualDayEarnings(virtualFly, opts),
      0,
    );
    assert.equal(
      estimateDayChoiceEarnings(virtualMon, "onsite-t", RATES, opts).total,
      0,
    );
    assert.equal(
      estimateDayChoiceEarnings(tonyWed, "virtual", RATES, opts).total,
      0,
    );
  });

  it("header equals the sum of that type's daily amounts", () => {
    const virtualDays =
      estimateDayChoiceEarnings(virtualMon, "virtual", RATES, opts).total +
      estimateDayChoiceEarnings(virtualTue, "virtual", RATES, opts).total +
      estimateDayChoiceEarnings(virtualFly, "virtual", RATES, opts).total;
    const tonyDays = estimateDayChoiceEarnings(
      tonyWed,
      "onsite-t",
      RATES,
      opts,
    ).total;
    const acoladDays = estimateDayChoiceEarnings(
      acoladThu,
      "onsite-x",
      RATES,
      opts,
    ).total;

    assert.equal(virtualDays, 600);
    assert.equal(tonyDays, 450);
    assert.equal(acoladDays, 500);

    assert.equal(
      estimateVirtualEventEarnings(event, opts).total,
      virtualDays,
    );
    assert.equal(
      estimateTonyOnsiteEventEarnings(event, RATES, opts).total,
      tonyDays,
    );
    assert.equal(
      estimateAcoladOnsiteEventEarnings(event, opts).total,
      acoladDays,
    );
    assert.equal(
      estimateEventChoiceEarnings(event, "virtual", RATES, opts).total,
      virtualDays,
    );
    assert.equal(
      estimateEventChoiceEarnings(event, "onsite-t", RATES, opts).total,
      tonyDays,
    );
    assert.equal(
      estimateEventChoiceEarnings(event, "onsite-x", RATES, opts).total,
      acoladDays,
    );
  });

  it("Tony day total at the top does not include the $400 project management line", () => {
    const header = estimateTonyOnsiteEventEarnings(event, RATES, opts);
    const invoice = buildInvoiceDoc(
      event,
      RATES,
      { accountInfo: "" },
      { ...opts, payer: "tony", expenses: event.invoiceExpenses ?? undefined },
    );
    assert.equal(header.total, 450);
    assert.equal(
      invoice.lines.some((line) => line.description === "Project management"),
      true,
    );
    assert.equal(invoice.grandTotal, 450 + 102.62 + 400);
    assert.notEqual(header.total, invoice.grandTotal);
    assert.equal(
      estimateAcoladOnsiteEventEarnings(event, opts).total,
      500,
    );
    assert.equal(estimateVirtualEventEarnings(event, opts).total, 600);
  });

  it("a mixed day bills each type on its own clock only", () => {
    const mixed = day({
      id: "mixed",
      calendarDate: "2027-01-13",
      payer: "tony",
      billingChoices: ["onsite-t", "virtual"],
      startedAt: "2027-01-13T14:00:00.000Z",
      endedAt: "2027-01-13T20:00:00.000Z",
      extraClocks: [
        {
          choice: "virtual",
          startedAt: "2027-01-13T21:00:00.000Z",
          endedAt: "2027-01-14T01:00:00.000Z",
        },
      ],
    });
    const mixedEvent = eventWith([mixed]);
    const tony = estimateDayChoiceEarnings(mixed, "onsite-t", RATES, opts);
    const virtual = estimateDayChoiceEarnings(mixed, "virtual", RATES, opts);
    assert.equal(tony.total, 450);
    assert.equal(tony.hoursMs, 6 * 3_600_000);
    assert.equal(virtual.total, 200);
    assert.equal(virtual.hoursMs, 4 * 3_600_000);
    assert.equal(
      estimateTonyOnsiteEventEarnings(mixedEvent, RATES, opts).total,
      450,
    );
    assert.equal(estimateVirtualEventEarnings(mixedEvent, opts).total, 200);
  });
});

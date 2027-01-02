import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applySavedDayTimes,
  dayPhase,
  eventSplit,
  type EventDay,
  type HourEvent,
} from "./hours.ts";
import {
  estimateAcoladOnsiteEventEarnings,
  estimateDayChoiceEarnings,
  estimateTonyOnsiteEventEarnings,
} from "./invoice.ts";
import { estimateVirtualEventEarnings } from "./virtualRates.ts";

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
    id: "ev_times",
    name: "Day times",
    workplaceName: "Venue",
    workplaceTimeZone: TZ,
    rangeStart: days[0]?.calendarDate ?? null,
    rangeEnd: days.at(-1)?.calendarDate ?? null,
    days,
    ...extra,
  };
}

describe("edit start and end times", () => {
  const now = new Date("2027-01-16T18:00:00.000Z");
  const opts = { now, timeZone: TZ };
  // Monday 2027-01-04, 9:00 AM–3:00 PM ET (6h weekday).
  const sixStart = "2027-01-04T14:00:00.000Z";
  const sixEnd = "2027-01-04T20:00:00.000Z";
  // Monday 2027-01-04, 9:00 AM–6:00 PM ET (9h weekday).
  const nineEnd = "2027-01-04T23:00:00.000Z";

  it("today event created without times can save start and end and count each type", () => {
    const blank = day({
      id: "today",
      calendarDate: "2027-01-04",
      payer: "tony",
      billingChoices: ["onsite-t", "virtual"],
      extraClocks: [{ choice: "virtual", startedAt: null, endedAt: null }],
    });
    assert.equal(dayPhase(blank), "ready");
    assert.equal(
      estimateDayChoiceEarnings(blank, "onsite-t", RATES, opts).total,
      0,
    );
    assert.equal(
      estimateDayChoiceEarnings(blank, "virtual", RATES, opts).total,
      0,
    );

    const saved = applySavedDayTimes(blank, sixStart, sixEnd);
    const event = eventWith([saved], { eventTypes: ["onsite-t", "virtual"] });
    assert.equal(dayPhase(saved), "finished");
    assert.equal(saved.startedAt, sixStart);
    assert.equal(saved.endedAt, sixEnd);
    assert.equal(
      estimateDayChoiceEarnings(saved, "onsite-t", RATES, opts).total,
      450,
    );
    assert.equal(
      estimateDayChoiceEarnings(saved, "virtual", RATES, opts).total,
      400,
    );
    assert.equal(
      estimateTonyOnsiteEventEarnings(event, RATES, opts).total,
      450,
    );
    assert.equal(estimateVirtualEventEarnings(event, opts).total, 400);
    assert.equal(eventSplit(event, now, TZ).totalMs, 6 * 3_600_000);
  });

  it("live day times can be edited and prices update", () => {
    const live = day({
      id: "live",
      calendarDate: "2027-01-04",
      payer: "acolad",
      startedAt: "2027-01-04T15:00:00.000Z",
      endedAt: null,
    });
    assert.equal(dayPhase(live), "running");

    const saved = applySavedDayTimes(live, sixStart, sixEnd);
    const event = eventWith([saved], { eventTypes: ["onsite-x"] });
    assert.equal(dayPhase(saved), "finished");
    assert.equal(
      estimateDayChoiceEarnings(saved, "onsite-x", RATES, opts).total,
      500,
    );
    assert.equal(
      estimateAcoladOnsiteEventEarnings(event, opts).total,
      500,
    );
  });

  it("ended day times can be edited and virtual 9h adds overtime", () => {
    const ended = day({
      id: "ended",
      calendarDate: "2027-01-04",
      workType: "virtual",
      payer: "acolad",
      startedAt: "2027-01-04T16:00:00.000Z",
      endedAt: "2027-01-04T18:00:00.000Z",
    });
    assert.equal(dayPhase(ended), "finished");
    assert.equal(
      estimateDayChoiceEarnings(ended, "virtual", RATES, opts).total,
      200,
    );

    const saved = applySavedDayTimes(ended, sixStart, nineEnd);
    const event = eventWith([saved], { eventTypes: ["virtual"] });
    assert.equal(saved.startedAt, sixStart);
    assert.equal(saved.endedAt, nineEnd);
    assert.equal(
      estimateDayChoiceEarnings(saved, "virtual", RATES, opts).total,
      475,
    );
    assert.equal(estimateVirtualEventEarnings(event, opts).total, 475);
  });

  it("onsite T as the second type still counts from the day's start and end", () => {
    const mixed = day({
      id: "t-second",
      calendarDate: "2027-01-04",
      workType: "virtual",
      payer: "acolad",
      billingChoices: ["onsite-t", "virtual"],
      extraClocks: [{ choice: "onsite-t", startedAt: null, endedAt: null }],
      startedAt: sixStart,
      endedAt: sixEnd,
    });
    assert.equal(
      estimateDayChoiceEarnings(mixed, "virtual", RATES, opts).total,
      400,
    );
    assert.equal(
      estimateDayChoiceEarnings(mixed, "onsite-t", RATES, opts).total,
      450,
    );
  });

  it("a leftover extra clock is not billed on top of the main clock", () => {
    const mixed = day({
      id: "leftover",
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
    const tony = estimateDayChoiceEarnings(mixed, "onsite-t", RATES, opts);
    const virtual = estimateDayChoiceEarnings(mixed, "virtual", RATES, opts);
    assert.equal(tony.total, 450);
    assert.equal(tony.hoursMs, 6 * 3_600_000);
    assert.equal(virtual.total, 200);
    assert.equal(virtual.hoursMs, 4 * 3_600_000);
  });

  it("saved events pick up edited times without being recreated", async () => {
    const { normalizeStatePayload } = await import("./storage.ts");
    const { mergeAppStates } = await import("./mergeState.ts");
    const stale = day({
      id: "saved",
      name: "Day 1",
      calendarDate: "2027-01-04",
      workType: "onsite",
      payer: "tony",
      startedAt: "2027-01-04T16:00:00.000Z",
      endedAt: "2027-01-04T18:00:00.000Z",
    });
    const edited = applySavedDayTimes(
      stale,
      sixStart,
      sixEnd,
      "2027-01-04T21:00:00.000Z",
    );
    const wrap = (row: EventDay) => ({
      settings: {
        workplace: { address: "Detroit, MI", timeZone: TZ },
        settingsAt: null,
      },
      events: [
        {
          id: "ev_saved",
          name: "Saved",
          workplaceName: "Venue",
          workplaceTimeZone: TZ,
          days: [row],
        },
      ],
      activeEventId: "ev_saved",
      activeDayId: null,
      deletedEventIds: {},
    });
    const merged = mergeAppStates(wrap(edited) as any, wrap(stale) as any);
    const loaded = normalizeStatePayload(merged);
    const next = loaded!.events[0]!.days[0]!;
    assert.equal(next.id, "saved");
    assert.equal(next.startedAt, sixStart);
    assert.equal(next.endedAt, sixEnd);
    assert.equal(
      estimateDayChoiceEarnings(next, "onsite-t", RATES, opts).total,
      450,
    );
  });
});

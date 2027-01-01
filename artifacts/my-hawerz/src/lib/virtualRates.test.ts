import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EventDay, HourEvent } from "./hours.ts";
import {
  estimateVirtualDayEarnings,
  estimateVirtualEventEarnings,
  isUsFederalHoliday,
  VIRTUAL_RATES,
} from "./virtualRates.ts";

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
    workType: "virtual",
    payer: "acolad",
    ...partial,
  };
}

describe("isUsFederalHoliday", () => {
  it("flags observed Independence Day and Thanksgiving 2026", () => {
    // Jul 4 2026 is Saturday → observed Friday Jul 3
    assert.equal(isUsFederalHoliday(new Date(2026, 6, 3)), true);
    assert.equal(isUsFederalHoliday(new Date(2026, 6, 4)), false);
    // 4th Thursday Nov 2026 = Nov 26
    assert.equal(isUsFederalHoliday(new Date(2026, 10, 26)), true);
    assert.equal(isUsFederalHoliday(new Date(2026, 10, 25)), false);
  });
});

describe("estimateVirtualDayEarnings", () => {
  it("weekday half day ≤4h → $200", () => {
    // Wed Dec 2 2026 9:00–12:00 ET = 3h
    const d = day({
      id: "d1",
      calendarDate: "2026-12-02",
      startedAt: "2026-12-02T14:00:00.000Z",
      endedAt: "2026-12-02T17:00:00.000Z",
    });
    assert.equal(
      estimateVirtualDayEarnings(d, { timeZone: "America/New_York" }),
      VIRTUAL_RATES.weekdayHalfDay,
    );
  });

  it("weekday full day >4–8h → $400", () => {
    // Wed Dec 2 2026 9:00–16:00 ET = 7h
    const d = day({
      id: "d2",
      calendarDate: "2026-12-02",
      startedAt: "2026-12-02T14:00:00.000Z",
      endedAt: "2026-12-02T21:00:00.000Z",
    });
    assert.equal(
      estimateVirtualDayEarnings(d, { timeZone: "America/New_York" }),
      VIRTUAL_RATES.weekdayFullDay,
    );
  });

  it("weekday 10h with evening night uses OT + night rates", () => {
    // Wed Dec 2 2026 14:00–00:00 ET = 10h (day 8h to 10pm, night 2h)
    const d = day({
      id: "d3",
      calendarDate: "2026-12-02",
      startedAt: "2026-12-02T19:00:00.000Z", // 2pm ET
      endedAt: "2026-12-03T05:00:00.000Z", // midnight ET
    });
    // 8h block $400 + 2h night OT $160 = $560
    assert.equal(
      estimateVirtualDayEarnings(d, { timeZone: "America/New_York" }),
      400 + 2 * VIRTUAL_RATES.weekdayNightPerHour,
    );
  });

  it("Saturday half day → $400", () => {
    const d = day({
      id: "d4",
      calendarDate: "2026-12-05", // Saturday
      startedAt: "2026-12-05T15:00:00.000Z",
      endedAt: "2026-12-05T18:00:00.000Z",
    });
    assert.equal(
      estimateVirtualDayEarnings(d, { timeZone: "America/New_York" }),
      VIRTUAL_RATES.weekendHalfDay,
    );
  });

  it("Saturday 10h → $800 + 2×$100", () => {
    const d = day({
      id: "d5",
      calendarDate: "2026-12-05",
      startedAt: "2026-12-05T14:00:00.000Z",
      endedAt: "2026-12-06T00:00:00.000Z", // 10h ET if 9am–7pm... 
    });
    // 14:00Z = 9am ET, 00:00Z next = 7pm ET = 10h
    assert.equal(
      estimateVirtualDayEarnings(d, { timeZone: "America/New_York" }),
      VIRTUAL_RATES.weekendFullDay + 2 * VIRTUAL_RATES.weekendOtPerHour,
    );
  });
});

describe("estimateVirtualDayEarnings exclusions", () => {
  const clocked = {
    calendarDate: "2026-12-02",
    startedAt: "2026-12-02T14:00:00.000Z",
    endedAt: "2026-12-02T21:00:00.000Z",
  } as const;

  it("fly in / fly out / load out / prep → $0 (show still counts)", () => {
    const tz = { timeZone: "America/New_York" };
    assert.equal(
      estimateVirtualDayEarnings(day({ id: "fi", ...clocked, flyIn: true }), tz),
      0,
    );
    assert.equal(
      estimateVirtualDayEarnings(
        day({ id: "fo", ...clocked, flyOut: true }),
        tz,
      ),
      0,
    );
    assert.equal(
      estimateVirtualDayEarnings(
        day({ id: "lo", ...clocked, loadOut: true }),
        tz,
      ),
      0,
    );
    assert.equal(
      estimateVirtualDayEarnings(day({ id: "pr", ...clocked, prep: true }), tz),
      0,
    );
    assert.equal(
      estimateVirtualDayEarnings(day({ id: "sh", ...clocked, show: true }), tz),
      VIRTUAL_RATES.weekdayFullDay,
    );
  });
});

describe("estimateVirtualEventEarnings", () => {
  it("sums day virtual totals", () => {
    const event: HourEvent = {
      id: "ev",
      name: "Test",
      workplaceName: "Remote",
      workplaceTimeZone: "America/New_York",
      days: [
        day({
          id: "a",
          calendarDate: "2026-12-02",
          workType: "virtual",
          startedAt: "2026-12-02T14:00:00.000Z",
          endedAt: "2026-12-02T17:00:00.000Z",
        }),
        day({
          id: "b",
          calendarDate: "2026-12-05",
          workType: "virtual",
          startedAt: "2026-12-05T15:00:00.000Z",
          endedAt: "2026-12-05T18:00:00.000Z",
        }),
      ],
      rangeStart: null,
      rangeEnd: null,
    };
    const est = estimateVirtualEventEarnings(event, {
      timeZone: "America/New_York",
    });
    assert.equal(
      est.total,
      VIRTUAL_RATES.weekdayHalfDay + VIRTUAL_RATES.weekendHalfDay,
    );
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EventDay } from "./hours.ts";
import {
  ACOLAD_ONSITE_RATES,
  estimateAcoladOnsiteDayEarnings,
  isAcoladTravelOnlyDay,
} from "./acoladOnsiteRates.ts";
import {
  buildInvoiceDoc,
  buildSheetsMonthPayloads,
  countingSystemForDay,
  estimateAcoladOnsiteEventEarnings,
  estimateDayEarnings,
  estimateEventEarnings,
  estimateTonyOnsiteEventEarnings,
  formatInvoiceHtml,
  formatInvoiceText,
  ONSITE_T_LABEL,
  ONSITE_X_LABEL,
  VIRTUAL_LABEL,
} from "./invoice.ts";
import { estimateVirtualEventEarnings } from "./virtualRates.ts";
import { estimateVirtualDayEarnings, VIRTUAL_RATES } from "./virtualRates.ts";

const TZ = "America/New_York";
const ROBBINS_RATES = {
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
    workType: "onsite",
    payer: "acolad",
    ...partial,
  };
}

function eventWith(days: EventDay[]) {
  return {
    id: "ev_count",
    name: "Count job",
    workplaceName: "Venue",
    workplaceTimeZone: TZ,
    rangeStart: days[0]?.calendarDate ?? null,
    rangeEnd: days.at(-1)?.calendarDate ?? null,
    days,
  };
}

describe("Acolad onsite work card", () => {
  it("weekday 6h onsite = $500 (full day once onsite, not prorated)", () => {
    const d = day({
      id: "wd6",
      calendarDate: "2027-01-15",
      startedAt: "2027-01-15T14:00:00.000Z",
      endedAt: "2027-01-15T20:00:00.000Z",
    });
    assert.equal(estimateAcoladOnsiteDayEarnings(d, { timeZone: TZ }), 500);
  });

  it("weekday 10h = $500 + 2×$100", () => {
    const d = day({
      id: "wd10",
      calendarDate: "2027-01-15",
      startedAt: "2027-01-15T14:00:00.000Z",
      endedAt: "2027-01-16T00:00:00.000Z",
    });
    assert.equal(
      estimateAcoladOnsiteDayEarnings(d, { timeZone: TZ }),
      500 + 2 * 100,
    );
  });

  it("weekday night hour replaces OT and does not stack", () => {
    // Fri 2:00 PM → midnight ET = 10h (8h day to 10pm, 2h night).
    const d = day({
      id: "wdnight",
      calendarDate: "2027-01-15",
      startedAt: "2027-01-15T19:00:00.000Z",
      endedAt: "2027-01-16T05:00:00.000Z",
    });
    const pay = estimateAcoladOnsiteDayEarnings(d, { timeZone: TZ });
    assert.equal(pay, 500 + 2 * ACOLAD_ONSITE_RATES.weekdayNightPerHour);
    assert.notEqual(
      pay,
      500 +
        2 * ACOLAD_ONSITE_RATES.weekdayOtPerHour +
        2 * ACOLAD_ONSITE_RATES.weekdayNightPerHour,
    );
  });

  it("counts fractional OT hours without rounding up", () => {
    const d = day({
      id: "wdhalf",
      calendarDate: "2027-01-15",
      startedAt: "2027-01-15T14:00:00.000Z",
      endedAt: "2027-01-15T22:30:00.000Z",
    });
    assert.equal(estimateAcoladOnsiteDayEarnings(d, { timeZone: TZ }), 550);
  });

  it("Saturday 6h = $1000", () => {
    const d = day({
      id: "sat6",
      calendarDate: "2027-01-16",
      startedAt: "2027-01-16T15:00:00.000Z",
      endedAt: "2027-01-16T21:00:00.000Z",
    });
    assert.equal(estimateAcoladOnsiteDayEarnings(d, { timeZone: TZ }), 1000);
  });

  it("Saturday 9h = $1000 + $100", () => {
    const d = day({
      id: "sat9",
      calendarDate: "2027-01-16",
      startedAt: "2027-01-16T14:00:00.000Z",
      endedAt: "2027-01-16T23:00:00.000Z",
    });
    assert.equal(estimateAcoladOnsiteDayEarnings(d, { timeZone: TZ }), 1100);
  });

  it("observed U.S. federal holiday uses the weekend/holiday card", () => {
    // Jul 4 2026 is Saturday → observed Friday Jul 3
    const d = day({
      id: "hol",
      calendarDate: "2026-07-03",
      startedAt: "2026-07-03T14:00:00.000Z",
      endedAt: "2026-07-03T20:00:00.000Z",
    });
    assert.equal(estimateAcoladOnsiteDayEarnings(d, { timeZone: TZ }), 1000);
  });
});

describe("Acolad onsite travel-only card", () => {
  it("weekday travel 4h = $250", () => {
    const d = day({
      id: "tr4",
      calendarDate: "2027-01-15",
      flyIn: true,
      startedAt: "2027-01-15T14:00:00.000Z",
      endedAt: "2027-01-15T18:00:00.000Z",
    });
    assert.equal(isAcoladTravelOnlyDay(d), true);
    assert.equal(estimateAcoladOnsiteDayEarnings(d, { timeZone: TZ }), 250);
  });

  it("weekday travel 10h = $375", () => {
    const d = day({
      id: "tr10",
      calendarDate: "2027-01-15",
      flyIn: true,
      startedAt: "2027-01-15T13:00:00.000Z",
      endedAt: "2027-01-15T23:00:00.000Z",
    });
    assert.equal(estimateAcoladOnsiteDayEarnings(d, { timeZone: TZ }), 375);
  });

  it("weekday travel 13h = $500", () => {
    const d = day({
      id: "tr13",
      calendarDate: "2027-01-15",
      flyOut: true,
      startedAt: "2027-01-15T12:00:00.000Z",
      endedAt: "2027-01-16T01:00:00.000Z",
    });
    assert.equal(estimateAcoladOnsiteDayEarnings(d, { timeZone: TZ }), 500);
  });

  it("weekend travel 4h = $500", () => {
    const d = day({
      id: "trsat",
      calendarDate: "2027-01-16",
      flyIn: true,
      startedAt: "2027-01-16T15:00:00.000Z",
      endedAt: "2027-01-16T19:00:00.000Z",
    });
    assert.equal(estimateAcoladOnsiteDayEarnings(d, { timeZone: TZ }), 500);
  });

  it("weekend travel over 8h stays $500 (sheet crop showed no longer row)", () => {
    const d = day({
      id: "trsat10",
      calendarDate: "2027-01-16",
      flyOut: true,
      startedAt: "2027-01-16T13:00:00.000Z",
      endedAt: "2027-01-16T23:00:00.000Z",
    });
    assert.equal(estimateAcoladOnsiteDayEarnings(d, { timeZone: TZ }), 500);
  });

  it("fly day with no hours bills the up-to-8 travel rate", () => {
    const d = day({
      id: "tr0",
      calendarDate: "2027-01-15",
      flyIn: true,
    });
    assert.equal(estimateAcoladOnsiteDayEarnings(d, { timeZone: TZ }), 250);
  });

  it("fly+show same day bills work plus one travel charge", () => {
    const d = day({
      id: "flywork",
      calendarDate: "2027-01-15",
      flyIn: true,
      show: true,
      startedAt: "2027-01-15T14:00:00.000Z",
      endedAt: "2027-01-15T20:00:00.000Z",
    });
    assert.equal(isAcoladTravelOnlyDay(d), false);
    assert.equal(estimateAcoladOnsiteDayEarnings(d, { timeZone: TZ }), 500 + 250);
  });
});

describe("Show plus flying", () => {
  it("weekday onsite A Show + Fly out with no clock is $500 + $250", () => {
    const d = day({
      id: "showfly",
      calendarDate: "2027-02-19",
      flyOut: true,
      show: true,
    });
    assert.equal(estimateAcoladOnsiteDayEarnings(d, { timeZone: TZ }), 750);
    assert.equal(
      estimateDayEarnings(d, ROBBINS_RATES, { timeZone: TZ }),
      750,
    );
  });

  it("the same fly day without Show stays travel-only", () => {
    const d = day({
      id: "flyonly",
      calendarDate: "2027-02-19",
      flyOut: true,
    });
    assert.equal(isAcoladTravelOnlyDay(d), true);
    assert.equal(estimateAcoladOnsiteDayEarnings(d, { timeZone: TZ }), 250);
  });

  it("Show without flying stays the $500 work rate", () => {
    const d = day({
      id: "showonly",
      calendarDate: "2027-02-19",
      show: true,
    });
    assert.equal(estimateAcoladOnsiteDayEarnings(d, { timeZone: TZ }), 500);
  });

  it("Show + Fly in and Fly out still charges travel once", () => {
    const d = day({
      id: "bothfly",
      calendarDate: "2027-02-19",
      flyIn: true,
      flyOut: true,
      show: true,
    });
    assert.equal(estimateAcoladOnsiteDayEarnings(d, { timeZone: TZ }), 750);
  });

  it("Prep or Load out plus flying stays on the work card", () => {
    const prep = day({
      id: "prepfly",
      calendarDate: "2027-02-19",
      flyOut: true,
      prep: true,
    });
    const loadOut = day({
      id: "loadfly",
      calendarDate: "2027-02-19",
      flyOut: true,
      loadOut: true,
    });
    assert.equal(estimateAcoladOnsiteDayEarnings(prep, { timeZone: TZ }), 500);
    assert.equal(estimateAcoladOnsiteDayEarnings(loadOut, { timeZone: TZ }), 500);
  });

  it("onsite T Show + flying adds $225 on top of the show/work amount", () => {
    const clocked = day({
      id: "tonyfly",
      calendarDate: "2027-02-19",
      payer: "tony",
      flyOut: true,
      show: true,
      startedAt: "2027-02-19T14:00:00.000Z",
      endedAt: "2027-02-19T20:00:00.000Z",
    });
    const unclockedShow = day({
      id: "tonyshow",
      calendarDate: "2027-02-19",
      payer: "tony",
      show: true,
    });
    const unclockedShowFly = day({
      id: "tonyshowfly",
      calendarDate: "2027-02-19",
      payer: "tony",
      flyOut: true,
      show: true,
    });
    const showWork = estimateDayEarnings(unclockedShow, ROBBINS_RATES, {
      timeZone: TZ,
    });
    assert.equal(showWork, 0);
    assert.equal(
      estimateDayEarnings(clocked, ROBBINS_RATES, { timeZone: TZ }),
      450 + 225,
    );
    assert.equal(
      estimateDayEarnings(unclockedShowFly, ROBBINS_RATES, { timeZone: TZ }),
      showWork + 225,
    );
  });

  it("Acolad invoice shows the show amount and the flying rate", () => {
    const d = day({
      id: "invshowfly",
      calendarDate: "2027-02-19",
      flyOut: true,
      show: true,
    });
    const event = eventWith([d]);
    const now = new Date("2027-02-20T12:00:00.000Z");
    const invoice = buildInvoiceDoc(
      event,
      ROBBINS_RATES,
      { accountInfo: "", clientLabel: "Acolad" },
      { now, timeZone: TZ, payer: "acolad" },
    );
    const work = invoice.lines.find((l) => l.kind === "work");
    const travel = invoice.lines.find((l) => l.kind === "travel");
    assert.equal(work?.total, 500);
    assert.equal(travel?.total, 250);
    assert.equal(invoice.grandTotal, 750 + 400);
    assert.equal(
      estimateAcoladOnsiteEventEarnings(event, { now, timeZone: TZ }).total,
      750,
    );
    assert.equal(
      estimateDayEarnings(d, ROBBINS_RATES, { now, timeZone: TZ }),
      750,
    );
  });

  it("Tony invoice shows the show/work line and the travel amount", () => {
    const d = day({
      id: "tonyinv",
      calendarDate: "2027-02-19",
      payer: "tony",
      flyOut: true,
      show: true,
      startedAt: "2027-02-19T14:00:00.000Z",
      endedAt: "2027-02-19T20:00:00.000Z",
    });
    const event = eventWith([d]);
    const now = new Date("2027-02-20T12:00:00.000Z");
    const invoice = buildInvoiceDoc(
      event,
      ROBBINS_RATES,
      { accountInfo: "", clientLabel: "Tony Robbins" },
      { now, timeZone: TZ, payer: "tony" },
    );
    const travel = invoice.lines.find((l) => l.kind === "travel");
    const work = invoice.lines.find((l) => l.kind === "work");
    assert.equal(travel?.total, 225);
    assert.equal(work?.total, 450);
    assert.equal(invoice.grandTotal, 450 + 225 + 400);
    assert.equal(
      estimateTonyOnsiteEventEarnings(event, ROBBINS_RATES, {
        now,
        timeZone: TZ,
      }).total,
      450 + 225 + 400,
    );
  });
});

describe("three counting systems stay separate", () => {
  it("Tony onsite 6h still $450", () => {
    const d = day({
      id: "tony6",
      calendarDate: "2027-01-15",
      payer: "tony",
      startedAt: "2027-01-15T14:00:00.000Z",
      endedAt: "2027-01-15T20:00:00.000Z",
    });
    assert.equal(countingSystemForDay(d), "tony-onsite");
    assert.equal(
      estimateDayEarnings(d, ROBBINS_RATES, { timeZone: TZ }),
      450,
    );
  });

  it("untagged onsite stays on Tony tiers", () => {
    const d = day({
      id: "untagged",
      calendarDate: "2027-01-15",
      payer: undefined,
      startedAt: "2027-01-15T14:00:00.000Z",
      endedAt: "2027-01-15T20:00:00.000Z",
    });
    assert.equal(countingSystemForDay(d), "tony-onsite");
    assert.equal(
      estimateDayEarnings(d, ROBBINS_RATES, { timeZone: TZ }),
      450,
    );
  });

  it("virtual day is unchanged on the virtual card", () => {
    const d = day({
      id: "virt",
      calendarDate: "2026-12-02",
      workType: "virtual",
      payer: "acolad",
      startedAt: "2026-12-02T14:00:00.000Z",
      endedAt: "2026-12-02T21:00:00.000Z",
    });
    assert.equal(countingSystemForDay(d), "acolad-virtual");
    assert.equal(
      estimateVirtualDayEarnings(d, { timeZone: TZ }),
      VIRTUAL_RATES.weekdayFullDay,
    );
    assert.equal(
      estimateDayEarnings(d, ROBBINS_RATES, { timeZone: TZ }),
      VIRTUAL_RATES.weekdayFullDay,
    );
    assert.notEqual(
      estimateDayEarnings(d, ROBBINS_RATES, { timeZone: TZ }),
      ACOLAD_ONSITE_RATES.weekdayFullDay,
    );
  });

  it("per-day invoiceRate override wins on Acolad onsite", () => {
    const d = day({
      id: "ovr",
      calendarDate: "2027-01-15",
      invoiceRate: 123,
      startedAt: "2027-01-15T14:00:00.000Z",
      endedAt: "2027-01-15T20:00:00.000Z",
    });
    assert.equal(estimateAcoladOnsiteDayEarnings(d, { timeZone: TZ }), 123);
  });
});

describe("counting surfaces use the same Acolad onsite amount", () => {
  /**
   * Surfaces that calculate or display day / event money:
   * - estimateAcoladOnsiteDayEarnings (Acolad onsite card)
   * - estimateDayEarnings (day row approx on the clock page)
   * - estimateAcoladOnsiteEventEarnings (event header + list "onsite A")
   * - estimateTonyOnsiteEventEarnings (header + list "T")
   * - estimateVirtualEventEarnings (virtual A)
   * - estimateEventEarnings (combined invoice-equivalent total)
   * - buildInvoiceDoc lines + grandTotal (on-screen invoice, copy, print, HTML)
   * - formatInvoiceText / formatInvoiceHtml
   * - buildSheetsMonthPayloads (Sheets export)
   * Virtual event approx stays on the virtual card and is not this path.
   */
  it("weekday 6h Acolad onsite is $500 on earnings, invoice, and Sheets", () => {
    const d = day({
      id: "surf",
      calendarDate: "2027-01-15",
      startedAt: "2027-01-15T14:00:00.000Z",
      endedAt: "2027-01-15T20:00:00.000Z",
    });
    const event = eventWith([d]);
    const now = new Date("2027-01-16T12:00:00.000Z");
    const card = estimateAcoladOnsiteDayEarnings(d, { now, timeZone: TZ });
    const dayPay = estimateDayEarnings(d, ROBBINS_RATES, { now, timeZone: TZ });
    const eventPay = estimateEventEarnings(event, ROBBINS_RATES, {
      now,
      timeZone: TZ,
    });
    const invoice = buildInvoiceDoc(
      event,
      ROBBINS_RATES,
      { accountInfo: "", clientLabel: "Acolad" },
      { now, timeZone: TZ, payer: "acolad" },
    );
    const sheets = buildSheetsMonthPayloads(
      event,
      ROBBINS_RATES,
      { accountInfo: "", clientLabel: "Acolad" },
      { now, timeZone: TZ, payer: "acolad" },
    );
    assert.equal(countingSystemForDay(d), "acolad-onsite");
    assert.equal(card, 500);
    assert.equal(dayPay, 500);
    assert.equal(eventPay.total, 500 + 400);
    assert.equal(invoice.lines[0]?.total, 500);
    assert.equal(invoice.grandTotal, 500 + 400);
    assert.equal(sheets[0]?.lines[0]?.total, 500);
    assert.equal(sheets[0]?.grandTotal, 500 + 400);
    assert.equal(
      invoice.lines.some((l) => l.description === "Project management"),
      true,
    );
    assert.match(formatInvoiceText(invoice), /\$500\.00/);
    assert.match(formatInvoiceHtml(invoice), /\$500\.00/);
  });

  it("hybrid event counts each day on its own card and exports payers separately", () => {
    const virtual = day({
      id: "v",
      calendarDate: "2027-01-04",
      workType: "virtual",
      payer: "acolad",
      startedAt: "2027-01-04T14:00:00.000Z",
      endedAt: "2027-01-04T20:00:00.000Z",
    });
    const tony = day({
      id: "t",
      calendarDate: "2027-01-12",
      payer: "tony",
      startedAt: "2027-01-12T14:00:00.000Z",
      endedAt: "2027-01-12T20:00:00.000Z",
    });
    const acoladOnsite = day({
      id: "a",
      calendarDate: "2027-01-15",
      payer: "acolad",
      startedAt: "2027-01-15T14:00:00.000Z",
      endedAt: "2027-01-15T20:00:00.000Z",
    });
    const event = eventWith([virtual, tony, acoladOnsite]);
    const now = new Date("2027-01-16T12:00:00.000Z");
    const virtualPay = estimateVirtualDayEarnings(virtual, { timeZone: TZ });
    assert.equal(countingSystemForDay(virtual), "acolad-virtual");
    assert.equal(countingSystemForDay(tony), "tony-onsite");
    assert.equal(countingSystemForDay(acoladOnsite), "acolad-onsite");
    assert.equal(
      estimateDayEarnings(tony, ROBBINS_RATES, { now, timeZone: TZ }),
      450,
    );
    assert.equal(
      estimateDayEarnings(acoladOnsite, ROBBINS_RATES, { now, timeZone: TZ }),
      500,
    );
    assert.equal(
      estimateDayEarnings(virtual, ROBBINS_RATES, { now, timeZone: TZ }),
      virtualPay,
    );
    const eventPay = estimateEventEarnings(event, ROBBINS_RATES, {
      now,
      timeZone: TZ,
    });
    assert.equal(eventPay.total, virtualPay + 450 + 500 + 400);

    const acoInv = buildInvoiceDoc(
      event,
      ROBBINS_RATES,
      { accountInfo: "", clientLabel: "Acolad" },
      { now, timeZone: TZ, payer: "acolad" },
    );
    const tonyInv = buildInvoiceDoc(
      event,
      ROBBINS_RATES,
      { accountInfo: "", clientLabel: "Tony Robbins" },
      { now, timeZone: TZ, payer: "tony" },
    );
    assert.equal(acoInv.grandTotal, virtualPay + 500);
    assert.equal(tonyInv.grandTotal, 450 + 400);
    assert.equal(
      acoInv.lines.some((l) => l.description === "Project management"),
      false,
    );
    assert.equal(
      tonyInv.lines.some((l) => l.description === "Project management"),
      true,
    );
    assert.equal(
      acoInv.lines.some((l) => l.dateLabel === "Jan 12"),
      false,
    );
    assert.deepEqual(
      tonyInv.lines.map((l) => l.dateLabel),
      ["Jan 12", ""],
    );

    const acoSheets = buildSheetsMonthPayloads(
      event,
      ROBBINS_RATES,
      { accountInfo: "", clientLabel: "Acolad" },
      { now, timeZone: TZ, payer: "acolad" },
    );
    const tonySheets = buildSheetsMonthPayloads(
      event,
      ROBBINS_RATES,
      { accountInfo: "", clientLabel: "Tony Robbins" },
      { now, timeZone: TZ, payer: "tony" },
    );
    assert.equal(acoSheets[0]?.tabName, "January 2027 Acolad");
    assert.equal(tonySheets[0]?.tabName, "January 2027 Tony Robbins");
    assert.equal(acoSheets[0]?.grandTotal, virtualPay + 500);
    assert.equal(tonySheets[0]?.grandTotal, 450 + 400);
  });

  it("hybrid header totals stay on three separate cards", () => {
    const virtual = day({
      id: "v",
      calendarDate: "2027-01-04",
      workType: "virtual",
      payer: "acolad",
      startedAt: "2027-01-04T14:00:00.000Z",
      endedAt: "2027-01-04T20:00:00.000Z",
    });
    const tony = day({
      id: "t",
      calendarDate: "2027-01-12",
      payer: "tony",
      startedAt: "2027-01-12T14:00:00.000Z",
      endedAt: "2027-01-12T20:00:00.000Z",
    });
    const acoladOnsite = day({
      id: "a",
      calendarDate: "2027-01-15",
      payer: "acolad",
      startedAt: "2027-01-15T14:00:00.000Z",
      endedAt: "2027-01-15T20:00:00.000Z",
    });
    const event = eventWith([virtual, tony, acoladOnsite]);
    const now = new Date("2027-01-16T12:00:00.000Z");
    const tonyHeader = estimateTonyOnsiteEventEarnings(event, ROBBINS_RATES, {
      now,
      timeZone: TZ,
    });
    const acoladOnsiteHeader = estimateAcoladOnsiteEventEarnings(event, {
      now,
      timeZone: TZ,
    });
    const virtualHeader = estimateVirtualEventEarnings(event, {
      now,
      timeZone: TZ,
    });
    assert.equal(tonyHeader.total, 450 + 400);
    assert.equal(acoladOnsiteHeader.total, 500);
    assert.equal(
      virtualHeader.total,
      estimateVirtualDayEarnings(virtual, { timeZone: TZ }),
    );
    assert.notEqual(tonyHeader.total, 450 + 500);
    assert.notEqual(acoladOnsiteHeader.total, virtualHeader.total + 500);
    assert.equal(acoladOnsiteHeader.total === virtualHeader.total, false);
    assert.equal(ONSITE_X_LABEL, "onsite A");
    assert.equal(ONSITE_T_LABEL, "onsite T");
    assert.equal(VIRTUAL_LABEL, "virtual A");
  });
});

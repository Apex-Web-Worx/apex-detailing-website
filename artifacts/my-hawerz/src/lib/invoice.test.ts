import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { HourEvent } from "./hours.ts";
import {
  buildInvoiceDoc,
  estimateDayEarnings,
  estimateEventEarnings,
  formatInvoiceDuration,
  formatInvoiceHtml,
  formatInvoiceText,
  formatMoney,
  formatMoneyShort,
  invoiceRatesFromSettings,
  workDayRateForHours,
} from "./invoice.ts";

const ROBBINS_RATES = {
  dayRate: 650,
  travelRate: 225,
  under10Rate: 450,
  over10Rate: 650,
  over14Rate: 850,
};

function sampleEvent(): HourEvent {
  return {
    id: "ev_sample",
    name: "Destiny",
    workplaceName: "Destiny",
    workplaceAddress: null,
    workplaceLat: null,
    workplaceLng: null,
    workplaceTimeZone: "America/New_York",
    workplaceRadiusMeters: null,
    rangeStart: "2025-11-02",
    rangeEnd: "2025-11-10",
    activeDayId: null,
    placeholderSyncedAt: null,
    invoiceExpenses: [
      { id: "exp1", label: "Lyft/Uber expenses", amount: 102.62 },
    ],
    days: [
      {
        id: "d_in",
        name: "Fly in",
        calendarDate: "2025-11-02",
        flyIn: true,
        flyOut: false,
        startedAt: null,
        endedAt: null,
        scheduledStartAt: null,
        scheduledEndAt: null,
        source: "manual",
        calendarSyncedAt: null,
        alertedHours: [],
        alertNonce: null,
      },
      {
        id: "d3",
        name: "Day 3",
        calendarDate: "2025-11-03",
        flyIn: false,
        flyOut: false,
        startedAt: "2025-11-03T14:00:00.000Z",
        endedAt: "2025-11-04T01:45:00.000Z",
        scheduledStartAt: null,
        scheduledEndAt: null,
        source: "manual",
        calendarSyncedAt: null,
        alertedHours: [],
        alertNonce: null,
      },
      {
        id: "d4",
        name: "Day 4",
        calendarDate: "2025-11-04",
        flyIn: false,
        flyOut: false,
        startedAt: "2025-11-04T14:00:00.000Z",
        endedAt: "2025-11-05T02:00:00.000Z",
        scheduledStartAt: null,
        scheduledEndAt: null,
        source: "manual",
        calendarSyncedAt: null,
        alertedHours: [],
        alertNonce: null,
        invoiceRate: 850,
      },
      {
        id: "d_out",
        name: "Fly out",
        calendarDate: "2025-11-10",
        flyIn: false,
        flyOut: true,
        startedAt: null,
        endedAt: null,
        scheduledStartAt: null,
        scheduledEndAt: null,
        source: "manual",
        calendarSyncedAt: null,
        alertedHours: [],
        alertNonce: null,
      },
    ],
  };
}

describe("formatInvoiceDuration", () => {
  it("matches sample style 11h45min / 12h", () => {
    assert.equal(formatInvoiceDuration(11 * 3_600_000 + 45 * 60_000), "11h45min");
    assert.equal(formatInvoiceDuration(12 * 3_600_000), "12h");
  });
});

describe("formatMoney", () => {
  it("formats USD with two decimals", () => {
    assert.equal(formatMoney(650), "$650.00");
    assert.equal(formatMoney(102.62), "$102.62");
  });
});

describe("formatMoneyShort", () => {
  it("drops .00 for whole dollars", () => {
    assert.equal(formatMoneyShort(2050), "$2,050");
    assert.equal(formatMoneyShort(102.62), "$102.62");
  });
});

describe("estimateEventEarnings", () => {
  it("matches invoice grand total from settings rates", () => {
    const rates = invoiceRatesFromSettings({
      invoiceDayRate: 650,
      invoiceTravelRate: 225,
      invoiceUnder10Rate: 450,
      invoiceOver14Rate: 850,
    });
    const est = estimateEventEarnings(sampleEvent(), rates, {
      now: new Date("2025-11-11T12:00:00.000Z"),
    });
    assert.equal(est.total, 450 + 650 + 850 + 102.62);
    assert.equal(est.currency, "USD");
  });
});

describe("estimateDayEarnings", () => {
  it("uses travel rate for fly days and tiers for work days", () => {
    const rates = invoiceRatesFromSettings({
      invoiceDayRate: 650,
      invoiceTravelRate: 225,
      invoiceUnder10Rate: 450,
      invoiceOver14Rate: 850,
    });
    const event = sampleEvent();
    const travel = event.days.find((d) => d.flyIn)!;
    const work = event.days.find((d) => !d.flyIn && !d.flyOut)!;
    assert.equal(
      estimateDayEarnings(travel, rates, {
        now: new Date("2025-11-11T12:00:00.000Z"),
      }),
      225,
    );
    assert.equal(
      estimateDayEarnings(work, rates, {
        now: new Date("2025-11-11T12:00:00.000Z"),
      }),
      650,
    );
  });
});

describe("workDayRateForHours", () => {
  it("uses Tony Robbins tiers: under 10 / over 10 / over 14", () => {
    assert.equal(workDayRateForHours(9.5 * 3_600_000, ROBBINS_RATES), 450);
    assert.equal(workDayRateForHours(10 * 3_600_000, ROBBINS_RATES), 650);
    assert.equal(workDayRateForHours(11.75 * 3_600_000, ROBBINS_RATES), 650);
    assert.equal(workDayRateForHours(14 * 3_600_000, ROBBINS_RATES), 850);
    assert.equal(workDayRateForHours(16 * 3_600_000, ROBBINS_RATES), 850);
  });
});

describe("buildInvoiceDoc", () => {
  it("builds travel + work + expense rows like the sample", () => {
    const doc = buildInvoiceDoc(
      sampleEvent(),
      ROBBINS_RATES,
      { accountInfo: "BANK AGCU 286582740 : 1900023943007, Michail Gurov" },
      { now: new Date("2025-11-11T12:00:00.000Z") },
    );

    assert.equal(doc.lines[0]?.kind, "travel");
    assert.equal(doc.lines[0]?.description, "Travel days");
    assert.equal(doc.lines[0]?.dateLabel, "Nov 2&10");
    assert.equal(doc.lines[0]?.rate, 225);
    assert.equal(doc.lines[0]?.total, 450);

    const work = doc.lines.filter((l) => l.kind === "work");
    assert.equal(work.length, 2);
    assert.equal(work[0]?.description, "11h45min");
    assert.equal(work[0]?.rate, 650); // over 10h tier
    assert.equal(work[1]?.rate, 850); // per-day override

    const expense = doc.lines.find((l) => l.kind === "expense");
    assert.equal(expense?.description, "Lyft/Uber expenses");
    assert.equal(expense?.total, 102.62);

    assert.equal(doc.grandTotal, 450 + 650 + 850 + 102.62);
  });
});

describe("formatInvoiceHtml", () => {
  it("includes green TOTAL column, account footer, and THANK YOU", () => {
    const doc = buildInvoiceDoc(
      sampleEvent(),
      ROBBINS_RATES,
      { accountInfo: "BANK AGCU 286582740 : 1900023943007, Michail Gurov" },
      { now: new Date("2025-11-11T12:00:00.000Z") },
    );
    const html = formatInvoiceHtml(doc);
    assert.match(html, /DESCRIPTION OF WORK/);
    assert.match(html, /#d5dfb8/);
    assert.match(html, /Account information: BANK AGCU/);
    assert.match(html, /THANK YOU/);
    assert.match(html, /\$2,?052\.62/);
    assert.match(html, /data:image\/(?:png|jpeg);base64,/);
    assert.match(html, /Michail Gurov/);
  });
});

describe("formatInvoiceText", () => {
  it("is copy-paste friendly", () => {
    const doc = buildInvoiceDoc(
      sampleEvent(),
      { dayRate: 650, travelRate: 225 },
      { accountInfo: "BANK test" },
      { now: new Date("2025-11-11T12:00:00.000Z") },
    );
    const text = formatInvoiceText(doc);
    assert.match(text, /Travel days/);
    assert.match(text, /TOTAL/);
    assert.match(text, /THANK YOU/);
  });
});

describe("buildSheetTabName", () => {
  it("builds Month Year Client tabs like the workbook", async () => {
    const { buildSheetTabName, buildSheetsInvoicePayload } = await import(
      "./invoice.ts"
    );
    const name = buildSheetTabName(sampleEvent(), "Tony Robbins");
    assert.equal(name, "November 2025 Tony Robbins");
    const doc = buildInvoiceDoc(
      sampleEvent(),
      { dayRate: 650, travelRate: 225 },
      {
        accountInfo: "BANK test",
        fromName: "Michail Gurov",
        fromAddress: "1114 E Lakota st, Nixa, MO 65714",
        phone: "(417) 527-6165",
        taxId: "84-4805066",
        billTo: "Robbins Research International, Inc.\n9051 Mira Mesa Blvd",
        invoiceNo: 7,
        clientLabel: "Tony Robbins",
      },
      { now: new Date("2025-11-11T12:00:00.000Z") },
    );
    const payload = buildSheetsInvoicePayload(doc);
    assert.equal(payload.tabName, "November 2025 Tony Robbins");
    assert.equal(payload.invoiceNo, 7);
    assert.equal(payload.invoiceDate, "2025/11/10");
    assert.equal(payload.fromName, "Michail Gurov");
    assert.equal(payload.billTo.length, 2);
    assert.equal(payload.phone, "(417) 527-6165");
    assert.ok(payload.logoPngBase64 && payload.logoPngBase64.length > 100);
    assert.equal(doc.logoStyle, "classic");
    const html = formatInvoiceHtml(doc);
    assert.match(html, /Michail Gurov/);
    assert.match(html, /BILL TO/);
    assert.match(html, /2025\/11\/10/);

    const markDoc = buildInvoiceDoc(
      sampleEvent(),
      { dayRate: 650, travelRate: 225 },
      {
        accountInfo: "BANK test",
        fromName: "Michail Gurov",
        clientLabel: "Tony Robbins",
        logoStyle: "mark",
      },
      { now: new Date("2025-11-11T12:00:00.000Z") },
    );
    assert.equal(markDoc.logoStyle, "mark");
    const markPayload = buildSheetsInvoicePayload(markDoc);
    assert.ok(
      markPayload.logoPngBase64 &&
        markPayload.logoPngBase64 !== payload.logoPngBase64,
    );
  });
});

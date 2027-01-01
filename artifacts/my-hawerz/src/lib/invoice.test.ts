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
    assert.equal(est.total, 450 + 650 + 850 + 102.62 + 400);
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

    const expense = doc.lines.find((l) => l.description === "Lyft/Uber expenses");
    assert.equal(expense?.total, 102.62);
    const projectManagement = doc.lines.find(
      (l) => l.description === "Project management",
    );
    assert.equal(projectManagement?.total, 400);

    assert.equal(doc.grandTotal, 450 + 650 + 850 + 102.62 + 400);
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
    assert.match(html, /Project management/);
    assert.match(html, /\$2,?452\.62/);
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

function splitPayerEvent(): HourEvent {
  return {
    id: "ev_split",
    name: "January job",
    workplaceName: "Remote",
    workplaceTimeZone: "America/New_York",
    rangeStart: "2027-01-04",
    rangeEnd: "2027-01-15",
    days: [
      {
        id: "d4",
        name: "Day 1 · Jan 4",
        calendarDate: "2027-01-04",
        workType: "virtual",
        payer: "acolad",
        startedAt: "2027-01-04T14:00:00.000Z",
        endedAt: "2027-01-04T20:00:00.000Z",
        source: "manual",
      },
      {
        id: "d12",
        name: "Day 2 · Jan 12",
        calendarDate: "2027-01-12",
        workType: "onsite",
        payer: "tony",
        startedAt: "2027-01-12T14:00:00.000Z",
        endedAt: "2027-01-12T23:00:00.000Z",
        source: "manual",
      },
      {
        id: "d15",
        name: "Day 3 · Jan 15",
        calendarDate: "2027-01-15",
        workType: "onsite",
        payer: "acolad",
        startedAt: "2027-01-15T14:00:00.000Z",
        endedAt: "2027-01-15T22:00:00.000Z",
        source: "manual",
      },
    ],
  };
}

describe("split payer invoices", () => {
  it("defaults untagged historical days to Tony onsite", async () => {
    const { dayInvoicePayer, dayWorkType } = await import("./hours.ts");
    const day = sampleEvent().days[1]!;
    assert.equal(day.workType, undefined);
    assert.equal(dayWorkType(day), "onsite");
    assert.equal(dayInvoicePayer(day), "tony");
    const doc = buildInvoiceDoc(
      sampleEvent(),
      ROBBINS_RATES,
      { accountInfo: "", clientLabel: "Tony Robbins" },
      { now: new Date("2025-11-11T12:00:00.000Z"), payer: "tony" },
    );
    assert.equal(doc.grandTotal, 450 + 650 + 850 + 102.62 + 400);
    const aco = buildInvoiceDoc(
      sampleEvent(),
      ROBBINS_RATES,
      { accountInfo: "", clientLabel: "Acolad" },
      { now: new Date("2025-11-11T12:00:00.000Z"), payer: "acolad" },
    );
    assert.equal(aco.lines.filter((l) => l.kind !== "expense").length, 0);
  });

  it("Acolad invoice excludes Tony days and uses the virtual rate card", async () => {
    const { estimateVirtualDayEarnings } = await import("./virtualRates.ts");
    const event = splitPayerEvent();
    const virtualDay = event.days[0]!;
    const virtualPay = estimateVirtualDayEarnings(virtualDay, {
      timeZone: "America/New_York",
    });
    assert.ok(virtualPay > 0);
    const doc = buildInvoiceDoc(
      event,
      ROBBINS_RATES,
      { accountInfo: "", clientLabel: "Acolad" },
      { now: new Date("2027-01-16T12:00:00.000Z"), payer: "acolad" },
    );
    const dates = doc.lines.map((l) => l.dateLabel);
    assert.ok(dates.includes("Jan 4"));
    assert.ok(dates.includes("Jan 15"));
    assert.equal(dates.includes("Jan 12"), false);
    const virtualLine = doc.lines.find((l) => l.dateLabel === "Jan 4");
    assert.equal(virtualLine?.total, virtualPay);
    assert.match(virtualLine?.description || "", /Virtual/);
    const onsiteAcolad = doc.lines.find((l) => l.dateLabel === "Jan 15");
    assert.equal(onsiteAcolad?.rate, 500);
    assert.equal(doc.sheetTabName, "January 2027 Acolad");
  });

  it("Tony invoice excludes virtual and Acolad onsite days", () => {
    const doc = buildInvoiceDoc(
      splitPayerEvent(),
      ROBBINS_RATES,
      { accountInfo: "", clientLabel: "Tony Robbins" },
      { now: new Date("2027-01-16T12:00:00.000Z"), payer: "tony" },
    );
    const dates = doc.lines.map((l) => l.dateLabel);
    assert.deepEqual(dates, ["Jan 12", ""]);
    assert.equal(doc.lines[0]?.rate, 450);
    assert.equal(
      doc.lines.some((l) => l.description === "Project management"),
      true,
    );
    assert.equal(doc.sheetTabName, "January 2027 Tony Robbins");
  });

  it("same-day virtual and onsite T hours bill on separate invoices", async () => {
    const { dayChoicesPatch } = await import("./hours.ts");
    const { estimateVirtualDayEarnings } = await import("./virtualRates.ts");
    const base = {
      id: "mix",
      name: "Day 1 · Jan 12",
      calendarDate: "2027-01-12",
      workType: "onsite" as const,
      payer: "tony" as const,
      startedAt: "2027-01-12T14:00:00.000Z",
      endedAt: "2027-01-12T20:00:00.000Z",
      source: "manual" as const,
    };
    const mixed = {
      ...base,
      ...dayChoicesPatch(base, ["onsite-t", "virtual"]),
      extraClocks: [
        {
          choice: "virtual" as const,
          startedAt: "2027-01-12T21:00:00.000Z",
          endedAt: "2027-01-13T01:00:00.000Z",
        },
      ],
    };
    const event = {
      id: "ev_mix",
      name: "Mixed day",
      workplaceName: "Remote",
      workplaceTimeZone: "America/New_York",
      days: [mixed],
    };
    const now = new Date("2027-01-16T12:00:00.000Z");
    const virtualPay = estimateVirtualDayEarnings(
      {
        ...mixed,
        workType: "virtual",
        payer: "acolad",
        startedAt: "2027-01-12T21:00:00.000Z",
        endedAt: "2027-01-13T01:00:00.000Z",
        billingChoices: ["virtual"],
        extraClocks: null,
      },
      { timeZone: "America/New_York" },
    );
    const tony = buildInvoiceDoc(
      event,
      ROBBINS_RATES,
      { accountInfo: "", clientLabel: "Tony Robbins" },
      { now, timeZone: "America/New_York", payer: "tony" },
    );
    const aco = buildInvoiceDoc(
      event,
      ROBBINS_RATES,
      { accountInfo: "", clientLabel: "Acolad" },
      { now, timeZone: "America/New_York", payer: "acolad" },
    );
    assert.equal(tony.grandTotal, 450 + 400);
    assert.equal(aco.grandTotal, virtualPay);
    assert.equal(
      aco.lines.some((l) => l.description === "Project management"),
      false,
    );
    assert.equal(tony.lines.some((l) => /Virtual/.test(l.description)), false);
  });

  it("sheet tab names differ per payer", async () => {
    const { buildSheetTabName } = await import("./invoice.ts");
    const event = splitPayerEvent();
    assert.notEqual(
      buildSheetTabName(event, "Acolad"),
      buildSheetTabName(event, "Tony Robbins"),
    );
    assert.equal(buildSheetTabName(event, "Acolad"), "January 2027 Acolad");
    assert.equal(
      buildSheetTabName(event, "Tony Robbins"),
      "January 2027 Tony Robbins",
    );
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
    assert.equal(payload.eventId, "ev_sample");
    assert.equal(payload.eventName, "Destiny");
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

describe("month tab Sheets payloads", () => {
  it("keeps the same month+client tab name for two January events", async () => {
    const { buildSheetsMonthPayloads } = await import("./invoice.ts");
    const first = splitPayerEvent();
    const second: HourEvent = {
      ...splitPayerEvent(),
      id: "ev_split_b",
      name: "January follow-up",
      rangeStart: "2027-01-20",
      rangeEnd: "2027-01-21",
      days: [
        {
          id: "d20",
          name: "Day 1 · Jan 20",
          calendarDate: "2027-01-20",
          workType: "virtual",
          payer: "acolad",
          startedAt: "2027-01-20T14:00:00.000Z",
          endedAt: "2027-01-20T20:00:00.000Z",
          source: "manual",
        },
      ],
    };
    const a = buildSheetsMonthPayloads(
      first,
      ROBBINS_RATES,
      { accountInfo: "", clientLabel: "Acolad" },
      { now: new Date("2027-01-22T12:00:00.000Z"), payer: "acolad" },
    );
    const b = buildSheetsMonthPayloads(
      second,
      ROBBINS_RATES,
      { accountInfo: "", clientLabel: "Acolad" },
      { now: new Date("2027-01-22T12:00:00.000Z"), payer: "acolad" },
    );
    assert.equal(a.length, 1);
    assert.equal(b.length, 1);
    assert.equal(a[0]?.tabName, "January 2027 Acolad");
    assert.equal(b[0]?.tabName, "January 2027 Acolad");
    assert.equal(a[0]?.eventId, "ev_split");
    assert.equal(b[0]?.eventId, "ev_split_b");
    assert.notEqual(a[0]?.eventId, b[0]?.eventId);
  });

  it("puts February days on a February tab, not the January tab", async () => {
    const { buildInvoiceDoc, buildSheetsMonthPayloads } = await import(
      "./invoice.ts"
    );
    const event: HourEvent = {
      ...splitPayerEvent(),
      id: "ev_span",
      name: "Span job",
      rangeStart: "2027-01-28",
      rangeEnd: "2027-02-03",
      days: [
        {
          id: "d_jan",
          name: "Jan 28",
          calendarDate: "2027-01-28",
          workType: "onsite",
          payer: "tony",
          startedAt: "2027-01-28T14:00:00.000Z",
          endedAt: "2027-01-28T22:00:00.000Z",
          source: "manual",
        },
        {
          id: "d_feb",
          name: "Feb 3",
          calendarDate: "2027-02-03",
          workType: "onsite",
          payer: "tony",
          startedAt: "2027-02-03T14:00:00.000Z",
          endedAt: "2027-02-03T22:00:00.000Z",
          source: "manual",
        },
      ],
    };
    const onScreen = buildInvoiceDoc(
      event,
      ROBBINS_RATES,
      { accountInfo: "", clientLabel: "Tony Robbins" },
      { now: new Date("2027-02-04T12:00:00.000Z"), payer: "tony" },
    );
    assert.equal(onScreen.lines.length, 3);
    const payloads = buildSheetsMonthPayloads(
      event,
      ROBBINS_RATES,
      { accountInfo: "", clientLabel: "Tony Robbins" },
      { now: new Date("2027-02-04T12:00:00.000Z"), payer: "tony" },
    );
    assert.deepEqual(
      payloads.map((p) => p.tabName),
      ["January 2027 Tony Robbins", "February 2027 Tony Robbins"],
    );
    assert.deepEqual(
      payloads[0]?.lines.map((l) => l.dateLabel),
      ["Jan 28", ""],
    );
    assert.equal(
      payloads[0]?.lines.some((l) => l.description === "Project management"),
      true,
    );
    assert.deepEqual(
      payloads[1]?.lines.map((l) => l.dateLabel),
      ["Feb 3"],
    );
    assert.equal(
      payloads[1]?.lines.some((l) => l.description === "Project management"),
      false,
    );
    assert.equal(payloads[0]?.eventId, "ev_span");
    assert.equal(payloads[1]?.eventId, "ev_span");
  });

  it("keeps Acolad and Tony Robbins on separate month tabs", async () => {
    const { buildSheetsMonthPayloads } = await import("./invoice.ts");
    const event = splitPayerEvent();
    const aco = buildSheetsMonthPayloads(
      event,
      ROBBINS_RATES,
      { accountInfo: "", clientLabel: "Acolad" },
      { now: new Date("2027-01-16T12:00:00.000Z"), payer: "acolad" },
    );
    const tony = buildSheetsMonthPayloads(
      event,
      ROBBINS_RATES,
      { accountInfo: "", clientLabel: "Tony Robbins" },
      { now: new Date("2027-01-16T12:00:00.000Z"), payer: "tony" },
    );
    assert.equal(aco[0]?.tabName, "January 2027 Acolad");
    assert.equal(tony[0]?.tabName, "January 2027 Tony Robbins");
    assert.equal(
      aco[0]?.lines.some((l) => l.dateLabel === "Jan 12"),
      false,
    );
    assert.deepEqual(
      tony[0]?.lines.map((l) => l.dateLabel),
      ["Jan 12", ""],
    );
    assert.equal(
      aco[0]?.lines.some((l) => l.description === "Project management"),
      false,
    );
    assert.equal(
      tony[0]?.lines.some((l) => l.description === "Project management"),
      true,
    );
  });
});

describe("project management line", () => {
  it("adds a default $400 Project management line to an existing event invoice", () => {
    const doc = buildInvoiceDoc(
      sampleEvent(),
      ROBBINS_RATES,
      { accountInfo: "" },
      { now: new Date("2025-11-11T12:00:00.000Z") },
    );
    const line = doc.lines.find((l) => l.description === "Project management");
    assert.equal(line?.total, 400);
    assert.equal(doc.grandTotal, 450 + 650 + 850 + 102.62 + 400);
  });

  it("keeps a deleted project management line gone", async () => {
    const { normalizeStatePayload } = await import("./storage.ts");
    const deleted = {
      ...sampleEvent(),
      projectManagementDeletedAt: "2026-12-10T04:00:00.000Z",
    };
    const doc = buildInvoiceDoc(
      deleted,
      ROBBINS_RATES,
      { accountInfo: "" },
      { now: new Date("2025-11-11T12:00:00.000Z") },
    );
    assert.equal(
      doc.lines.some((l) => l.description === "Project management"),
      false,
    );
    assert.equal(doc.grandTotal, 450 + 650 + 850 + 102.62);

    const normalized = normalizeStatePayload({
      events: [deleted as unknown as Record<string, unknown>],
    });
    assert.equal(
      normalized?.events[0]?.projectManagementDeletedAt,
      "2026-12-10T04:00:00.000Z",
    );
    const reloaded = buildInvoiceDoc(
      normalized!.events[0]!,
      ROBBINS_RATES,
      { accountInfo: "" },
      { now: new Date("2025-11-11T12:00:00.000Z") },
    );
    assert.equal(
      reloaded.lines.some((l) => l.description === "Project management"),
      false,
    );
  });

  it("puts the one $400 line on Tony when both invoices exist, and on Acolad when that is the only invoice", async () => {
    const { estimateVirtualDayEarnings } = await import("./virtualRates.ts");
    const mixed = splitPayerEvent();
    const now = new Date("2027-01-16T12:00:00.000Z");
    const tony = buildInvoiceDoc(
      mixed,
      ROBBINS_RATES,
      { accountInfo: "", clientLabel: "Tony Robbins" },
      { now, payer: "tony" },
    );
    const aco = buildInvoiceDoc(
      mixed,
      ROBBINS_RATES,
      { accountInfo: "", clientLabel: "Acolad" },
      { now, payer: "acolad" },
    );
    assert.equal(
      tony.lines.filter((l) => l.description === "Project management").length,
      1,
    );
    assert.equal(
      aco.lines.some((l) => l.description === "Project management"),
      false,
    );
    assert.equal(tony.grandTotal, 450 + 400);

    const acoladOnly: HourEvent = {
      ...splitPayerEvent(),
      id: "ev_acolad_only",
      days: splitPayerEvent().days.filter((d) => d.payer === "acolad"),
    };
    const acoladDoc = buildInvoiceDoc(
      acoladOnly,
      ROBBINS_RATES,
      { accountInfo: "", clientLabel: "Acolad" },
      { now, payer: "acolad" },
    );
    const virtualPay = estimateVirtualDayEarnings(acoladOnly.days[0]!, {
      timeZone: "America/New_York",
    });
    assert.equal(
      acoladDoc.lines.filter((l) => l.description === "Project management")
        .length,
      1,
    );
    assert.equal(acoladDoc.grandTotal, virtualPay + 500 + 400);
  });
});

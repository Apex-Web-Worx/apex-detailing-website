import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  fallbackLegacyEventId,
  invoiceSanitizeFailure,
  isAllowedSheetsWebhook,
  rateLimitSheetsExport,
  sanitizePayload,
  sheetsRedirectMethod,
} from "./sheets-invoice.ts";
import { applyMonthTabExport } from "../src/lib/sheetsMonthTab.ts";

describe("isAllowedSheetsWebhook", () => {
  it("allows Apps Script exec /dev deploy URLs", () => {
    assert.equal(
      isAllowedSheetsWebhook(
        "https://script.google.com/macros/s/AKfycbxTEST123/exec",
      ),
      true,
    );
    assert.equal(
      isAllowedSheetsWebhook(
        "https://script.google.com/macros/s/AKfycbxTEST123/dev",
      ),
      true,
    );
  });

  it("allows googleusercontent hosts used by Script redirects", () => {
    assert.equal(
      isAllowedSheetsWebhook(
        "https://script.googleusercontent.com/macros/echo?user_content_key=abc",
      ),
      true,
    );
  });

  it("rejects http and non-Google hosts", () => {
    assert.equal(
      isAllowedSheetsWebhook(
        "http://script.google.com/macros/s/AKfycbxTEST123/exec",
      ),
      false,
    );
    assert.equal(
      isAllowedSheetsWebhook("https://evil.example/macros/s/x/exec"),
      false,
    );
    assert.equal(
      isAllowedSheetsWebhook("https://script.google.com/macros/s/x/run"),
      false,
    );
  });
});

describe("rateLimitSheetsExport", () => {
  it("allows up to the limit then blocks", () => {
    const id = `test-${Date.now()}-${Math.random()}`;
    for (let i = 0; i < 3; i++) {
      assert.equal(rateLimitSheetsExport(id, 3, 60_000), true);
    }
    assert.equal(rateLimitSheetsExport(id, 3, 60_000), false);
  });
});

describe("sanitizePayload", () => {
  const base = {
    tabName: "January 2027 Acolad",
    eventId: "ev_split",
    eventName: "January job",
    lines: [
      {
        dateLabel: "Jan 4",
        description: "Virtual",
        hoursLabel: "",
        rate: 300,
        total: 300,
        kind: "work",
      },
    ],
  };

  it("keeps the stable event id on the Sheets payload", () => {
    const clean = sanitizePayload(base);
    assert.equal(clean?.eventId, "ev_split");
    assert.equal(clean?.eventName, "January job");
    assert.equal(clean?.tabName, "January 2027 Acolad");
  });

  it("accepts the current payload that includes eventId", () => {
    const clean = sanitizePayload(base);
    assert.equal(clean?.eventId, "ev_split");
    assert.equal(clean?.eventName, "January job");
  });

  it("accepts the pre-#154 client payload with a fallback id, not a bare reject", () => {
    const legacy = {
      tabName: "January 2027 Acolad",
      fromName: "Michail Gurov",
      fromAddress: ["1114 E Lakota st, Nixa, MO 65714"],
      phone: "(417) 527-6165",
      taxId: "84-4805066",
      billTo: ["Acolad"],
      invoiceNo: 7,
      invoiceDate: "2027/01/15",
      projectTitle: "PROJECT DETAILS",
      accountInfo: "BANK test",
      currency: "USD",
      grandTotal: 300,
      lines: [
        {
          dateLabel: "Jan 4",
          description: "Virtual",
          hoursLabel: "",
          rate: 300,
          total: 300,
          kind: "work",
        },
      ],
    };
    assert.equal(
      Object.prototype.hasOwnProperty.call(legacy, "eventId"),
      false,
    );
    const clean = sanitizePayload(legacy);
    assert.ok(clean);
    assert.equal(typeof clean?.eventId, "string");
    assert.match(String(clean?.eventId), /^legacy_[0-9a-f]{32}$/);
    assert.notEqual(clean?.eventId, legacy.tabName);
    assert.equal(sanitizePayload(legacy)?.eventId, clean?.eventId);
    assert.equal(sanitizePayload(base)?.eventId, "ev_split");
  });

  it("gives two different legacy events on the same month tab different fallback ids", () => {
    const first = sanitizePayload({
      tabName: "January 2027 Acolad",
      invoiceDate: "2027/01/15",
      lines: [
        {
          dateLabel: "Jan 4",
          description: "Virtual",
          hoursLabel: "",
          rate: 300,
          total: 300,
          kind: "work",
        },
      ],
    });
    const second = sanitizePayload({
      tabName: "January 2027 Acolad",
      invoiceDate: "2027/01/21",
      lines: [
        {
          dateLabel: "Jan 20",
          description: "Virtual",
          hoursLabel: "",
          rate: 300,
          total: 300,
          kind: "work",
        },
      ],
    });
    assert.ok(first?.eventId);
    assert.ok(second?.eventId);
    assert.notEqual(first?.eventId, second?.eventId);

    const created = applyMonthTabExport(null, {
      tabName: "January 2027 Acolad",
      eventId: String(first?.eventId),
      eventName: String(first?.eventName),
      lines: first?.lines as Array<{
        dateLabel: string;
        description: string;
        hoursLabel: string;
        rate: number | null;
        total: number;
        kind: string;
      }>,
    });
    const appended = applyMonthTabExport(created.tab, {
      tabName: "January 2027 Acolad",
      eventId: String(second?.eventId),
      eventName: String(second?.eventName),
      lines: second?.lines as Array<{
        dateLabel: string;
        description: string;
        hoursLabel: string;
        rate: number | null;
        total: number;
        kind: string;
      }>,
    });
    assert.equal(appended.mode, "appended");
    assert.equal(appended.tab.events.length, 2);

    const updated = applyMonthTabExport(appended.tab, {
      tabName: "January 2027 Acolad",
      eventId: "ev_split",
      eventName: "January job",
      lines: [
        {
          dateLabel: "Jan 4",
          description: "Virtual",
          hoursLabel: "",
          rate: 300,
          total: 300,
          kind: "work",
        },
      ],
    });
    const sameEventAgain = applyMonthTabExport(updated.tab, {
      tabName: "January 2027 Acolad",
      eventId: "ev_split",
      eventName: "January job",
      lines: [
        {
          dateLabel: "Jan 4",
          description: "Virtual · 8h",
          hoursLabel: "",
          rate: 400,
          total: 400,
          kind: "work",
        },
      ],
    });
    assert.equal(updated.mode, "appended");
    assert.equal(sameEventAgain.mode, "updated");
    assert.equal(sameEventAgain.tab.events.length, 3);
    assert.equal(
      sameEventAgain.tab.events.find((event) => event.eventId === "ev_split")
        ?.lines[0]?.total,
      400,
    );
  });

  it("does not invent an id from the tab name when the lines cannot identify the event", () => {
    const blank = {
      tabName: "January 2027 Acolad",
      invoiceDate: "2027/01/15",
      lines: [
        {
          dateLabel: "",
          description: "",
          hoursLabel: "",
          rate: null,
          total: 0,
          kind: "work",
        },
      ],
    };
    assert.equal(sanitizePayload(blank), null);
    assert.equal(
      fallbackLegacyEventId({
        tabName: blank.tabName,
        invoiceDate: blank.invoiceDate,
        lines: blank.lines,
      }),
      null,
    );
    const failure = invoiceSanitizeFailure(blank);
    assert.equal(failure.error, "invoice_stale_client");
    assert.equal(failure.hint, "reopen_hawerz");
    assert.match(String(failure.message), /Close and reopen hawerz/);
    assert.match(String(failure.message), /Add event to month tab again/);
  });

  it("still rejects a payload with no tab name or no lines", () => {
    assert.equal(sanitizePayload({ ...base, tabName: "" }), null);
    assert.equal(sanitizePayload({ ...base, lines: [] }), null);
    assert.equal(invoiceSanitizeFailure({ tabName: "" }).error, "invoice_invalid");
  });
});

describe("sheetsRedirectMethod", () => {
  it("switches POST→GET on 302/303 (Apps Script ContentService)", () => {
    assert.equal(sheetsRedirectMethod(302, "POST"), "GET");
    assert.equal(sheetsRedirectMethod(303, "POST"), "GET");
    assert.equal(sheetsRedirectMethod(301, "POST"), "GET");
  });

  it("keeps method on 307/308", () => {
    assert.equal(sheetsRedirectMethod(307, "POST"), "POST");
    assert.equal(sheetsRedirectMethod(308, "GET"), "GET");
  });
});

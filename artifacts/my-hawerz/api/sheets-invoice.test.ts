import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isAllowedSheetsWebhook,
  rateLimitSheetsExport,
  sanitizePayload,
  sheetsRedirectMethod,
} from "./sheets-invoice.ts";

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

  it("rejects a payload with no event id", () => {
    assert.equal(sanitizePayload({ ...base, eventId: "" }), null);
    assert.equal(sanitizePayload({ ...base, eventId: undefined }), null);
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

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isAllowedSheetsWebhook,
  rateLimitSheetsExport,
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

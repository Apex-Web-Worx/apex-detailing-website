import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  applyMonthTabExport,
  sheetsAppendConfirmed,
  sheetsExportFailureMessage,
  sheetsExportStatusMessage,
} from "./sheetsMonthTab.ts";

const here = dirname(fileURLToPath(import.meta.url));

describe("applyMonthTabExport", () => {
  it("creates, appends a second event, and updates the same event id", () => {
    const created = applyMonthTabExport(null, {
      tabName: "January 2027 Acolad",
      eventId: "ev_a",
      eventName: "Virtual week",
      lines: [
        {
          dateLabel: "Jan 4",
          description: "Virtual · 6h",
          hoursLabel: "",
          rate: 300,
          total: 300,
          kind: "work",
        },
      ],
    });
    assert.equal(created.mode, "created");
    assert.equal(created.tab.events.length, 1);
    assert.equal(created.tabTotal, 300);

    const appended = applyMonthTabExport(created.tab, {
      tabName: "January 2027 Acolad",
      eventId: "ev_b",
      eventName: "Follow-up",
      lines: [
        {
          dateLabel: "Jan 20",
          description: "Virtual · 6h",
          hoursLabel: "",
          rate: 300,
          total: 300,
          kind: "work",
        },
      ],
    });
    assert.equal(appended.mode, "appended");
    assert.equal(appended.tab.events.length, 2);
    assert.equal(appended.tab.events[0]?.eventId, "ev_a");
    assert.equal(appended.tabTotal, 600);

    const updated = applyMonthTabExport(appended.tab, {
      tabName: "January 2027 Acolad",
      eventId: "ev_a",
      eventName: "Virtual week",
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
    assert.equal(updated.mode, "updated");
    assert.equal(updated.tab.events.length, 2);
    assert.equal(updated.tab.events[0]?.lines[0]?.total, 400);
    assert.equal(updated.tab.events[1]?.eventId, "ev_b");
    assert.equal(updated.tabTotal, 700);
  });
});

describe("sheetsExportFailureMessage", () => {
  it("tells the user to close and reopen hawerz instead of invoice_invalid", () => {
    const msg = sheetsExportFailureMessage({
      error: "invoice_invalid",
      status: 400,
    });
    assert.equal(
      msg,
      "Close and reopen hawerz, then tap Add event to month tab again.",
    );
    assert.equal(msg.includes("invoice_invalid"), false);
    assert.equal(
      sheetsExportFailureMessage({ error: "invoice_stale_client" }),
      msg,
    );
  });
});

describe("sheetsExportStatusMessage", () => {
  it("says the event was added to the month tab when the new script confirms append", () => {
    const msg = sheetsExportStatusMessage({
      tabName: "January 2027 Acolad",
      eventName: "Follow-up",
      mode: "appended",
      scriptVersion: 5,
      supportsAppend: true,
    });
    assert.equal(msg.appendConfirmed, true);
    assert.match(msg.text, /Added “Follow-up” to “January 2027 Acolad”/);
    assert.equal(msg.text.includes("replace"), false);
  });

  it("does not claim append when the deployed script is the old replace version", () => {
    assert.equal(
      sheetsAppendConfirmed({
        mode: null,
        scriptVersion: 4,
        supportsAppend: false,
      }),
      false,
    );
    const msg = sheetsExportStatusMessage({
      tabName: "January 2027 Acolad",
      eventName: "Follow-up",
      mode: null,
      scriptVersion: 4,
    });
    assert.equal(msg.appendConfirmed, false);
    assert.match(msg.text, /still replaces the whole month tab/);
    assert.match(msg.text, /Redeploy/);
    assert.equal(msg.text.includes("Added “Follow-up”"), false);
  });
});

describe("hawerz-invoice-sheets.gs", () => {
  it("documents append behavior and no longer deletes the month tab", () => {
    const src = readFileSync(
      join(here, "../../scripts/hawerz-invoice-sheets.gs"),
      "utf8",
    );
    assert.match(src, /var SCRIPT_VERSION = 5/);
    assert.match(src, /supportsAppend: true/);
    assert.match(src, /HAWERZ_EVENT:/);
    assert.match(src, /Never deleteSheet/);
    assert.equal(src.includes("ss.deleteSheet"), false);
    assert.match(src, /mode: merged.mode/);
  });
});

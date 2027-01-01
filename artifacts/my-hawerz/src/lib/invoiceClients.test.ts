import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ACOLAD_CLIENT_ID,
  ACOLAD_INVOICE_CLIENT,
  DEFAULT_INVOICE_FROM,
  attachLegacyRobbinsWebhook,
  mergeInvoiceClients,
  normalizeInvoiceClients,
  removeInvoiceClient,
  ROBBINS_CLIENT_ID,
  ROBBINS_INVOICE_CLIENT,
  ROBBINS_RATE_SCHEDULE,
  seedClientsFromLegacy,
  sheetsWebhookForClient,
  normalizeSpreadsheetUrl,
  spreadsheetUrlForClient,
  upsertInvoiceClient,
  invoiceFromNeedsSeed,
  withClientSheetsUrl,
  withClientSheetsWebhook,
  withDefaultInvoiceFrom,
} from "./invoiceClients.ts";

describe("invoiceClients", () => {
  it("always seeds Robbins Research when the directory is empty", () => {
    const clients = seedClientsFromLegacy({
      clients: [],
      label: "",
      billTo: "",
    });
    const robbins = clients.find((c) => c.id === ROBBINS_CLIENT_ID);
    assert.equal(clients.length, 2);
    assert.equal(robbins?.label, "Tony Robbins");
    assert.match(robbins?.billTo || "", /Robbins Research International/);
    assert.match(robbins?.billTo || "", /9051 Mira Mesa Blvd/);
    assert.deepEqual(robbins?.rates, ROBBINS_RATE_SCHEDULE);
    assert.equal(clients.some((c) => /acolad/i.test(c.label)), true);
  });

  it("keeps Tony Robbins rate schedule on the built-in client", () => {
    assert.equal(ROBBINS_INVOICE_CLIENT.rates?.travel, 225);
    assert.equal(ROBBINS_INVOICE_CLIENT.rates?.under10, 450);
    assert.equal(ROBBINS_INVOICE_CLIENT.rates?.over10, 650);
    assert.equal(ROBBINS_INVOICE_CLIENT.rates?.over14, 850);
  });

  it("keeps Robbins when seeding from matching legacy fields", () => {
    const clients = seedClientsFromLegacy({
      clients: [],
      label: "Tony Robbins",
      billTo: ROBBINS_INVOICE_CLIENT.billTo,
    });
    assert.equal(clients.some((c) => c.id === ROBBINS_CLIENT_ID), true);
    assert.equal(clients.some((c) => /acolad/i.test(c.label)), true);
  });

  it("upserts by label and select fills fields", () => {
    const first = upsertInvoiceClient([], {
      label: "Tony Robbins",
      billTo: "Line 1\nLine 2",
    });
    assert.equal(first.clients.length, 1);
    const second = upsertInvoiceClient(first.clients, {
      label: "Tony Robbins",
      billTo: "Updated address",
    });
    assert.equal(second.clients.length, 1);
    assert.equal(second.client.billTo, "Updated address");
  });

  it("merges directories across devices by id", () => {
    const a = normalizeInvoiceClients([
      { id: "cli_a", label: "Alpha", billTo: "A" },
    ]);
    const b = normalizeInvoiceClients([
      { id: "cli_b", label: "Beta", billTo: "B street" },
      { id: "cli_a", label: "Alpha", billTo: "A longer bill to block" },
    ]);
    const merged = mergeInvoiceClients(a, b);
    assert.equal(merged.length, 2);
    assert.equal(
      merged.find((c) => c.id === "cli_a")?.billTo,
      "A longer bill to block",
    );
  });

  it("removes a client", () => {
    const { clients } = upsertInvoiceClient([], {
      label: "X",
      billTo: "Y",
    });
    const id = clients[0]!.id;
    assert.equal(removeInvoiceClient(clients, id).length, 0);
  });

  it("falls back to the legacy webhook only for Tony Robbins", () => {
    const legacy = "https://script.google.com/macros/s/tonylegacy/exec";
    assert.equal(
      sheetsWebhookForClient(ROBBINS_INVOICE_CLIENT, legacy),
      legacy,
    );
    assert.equal(sheetsWebhookForClient(ACOLAD_INVOICE_CLIENT, legacy), "");
    assert.equal(
      sheetsWebhookForClient(
        { ...ACOLAD_INVOICE_CLIENT, sheetsWebhook: "https://script.google.com/macros/s/acolad/exec" },
        legacy,
      ),
      "https://script.google.com/macros/s/acolad/exec",
    );
  });

  it("copies the legacy webhook onto Tony Robbins only", () => {
    const next = attachLegacyRobbinsWebhook(
      [ACOLAD_INVOICE_CLIENT, ROBBINS_INVOICE_CLIENT],
      "https://script.google.com/macros/s/tonylegacy/exec",
    );
    assert.equal(
      next.find((c) => c.id === ROBBINS_CLIENT_ID)?.sheetsWebhook,
      "https://script.google.com/macros/s/tonylegacy/exec",
    );
    assert.equal(
      next.find((c) => c.id === ACOLAD_CLIENT_ID)?.sheetsWebhook,
      undefined,
    );
  });

  it("keeps a saved client webhook when the other device sends a blank", () => {
    const local = normalizeInvoiceClients([
      {
        id: ACOLAD_CLIENT_ID,
        label: "Acolad",
        billTo: "Acolad",
        sheetsWebhook: "https://script.google.com/macros/s/acolad/exec",
      },
    ]);
    const cloud = normalizeInvoiceClients([
      { id: ACOLAD_CLIENT_ID, label: "Acolad", billTo: "Acolad billing" },
    ]);
    const merged = mergeInvoiceClients(local, cloud);
    assert.equal(
      merged.find((c) => c.id === ACOLAD_CLIENT_ID)?.sheetsWebhook,
      "https://script.google.com/macros/s/acolad/exec",
    );
  });

  it("accepts common Google Sheets workbook URLs and rejects others", () => {
    const example =
      "https://docs.google.com/spreadsheets/d/1MuhmLSUMfhmfRYLvO26XtZE1MhDDU7geHW-jw0Cr0YU/edit#gid=1353351758";
    assert.equal(normalizeSpreadsheetUrl(example), example);
    assert.equal(
      normalizeSpreadsheetUrl(
        "https://docs.google.com/spreadsheets/d/1MuhmLSUMfhmfRYLvO26XtZE1MhDDU7geHW-jw0Cr0YU/edit?usp=sharing",
      ),
      "https://docs.google.com/spreadsheets/d/1MuhmLSUMfhmfRYLvO26XtZE1MhDDU7geHW-jw0Cr0YU/edit?usp=sharing",
    );
    assert.equal(
      normalizeSpreadsheetUrl(
        "https://docs.google.com/spreadsheets/u/0/d/abcDEF123_-xyz/edit",
      ),
      "https://docs.google.com/spreadsheets/u/0/d/abcDEF123_-xyz/edit",
    );
    assert.equal(
      normalizeSpreadsheetUrl(
        "docs.google.com/spreadsheets/d/abcDEF123_-xyz/edit",
      ),
      "https://docs.google.com/spreadsheets/d/abcDEF123_-xyz/edit",
    );
    assert.equal(
      normalizeSpreadsheetUrl(
        "https://script.google.com/macros/s/abc123/exec",
      ),
      "",
    );
    assert.equal(
      normalizeSpreadsheetUrl("https://docs.google.com/document/d/abc/edit"),
      "",
    );
    assert.equal(normalizeSpreadsheetUrl("https://example.com/sheet"), "");
    assert.equal(normalizeSpreadsheetUrl("not a url"), "");
  });

  it("keeps a saved spreadsheet URL when the other device sends a blank", () => {
    const example =
      "https://docs.google.com/spreadsheets/d/1MuhmLSUMfhmfRYLvO26XtZE1MhDDU7geHW-jw0Cr0YU/edit#gid=1353351758";
    const local = normalizeInvoiceClients([
      {
        id: ACOLAD_CLIENT_ID,
        label: "Acolad",
        billTo: "Acolad",
        sheetsUrl: example,
      },
    ]);
    const cloud = normalizeInvoiceClients([
      { id: ACOLAD_CLIENT_ID, label: "Acolad", billTo: "Acolad billing" },
    ]);
    const merged = mergeInvoiceClients(local, cloud);
    assert.equal(
      merged.find((c) => c.id === ACOLAD_CLIENT_ID)?.sheetsUrl,
      example,
    );
  });

  it("saves a spreadsheet URL on one client without changing the other", () => {
    const example =
      "https://docs.google.com/spreadsheets/d/1MuhmLSUMfhmfRYLvO26XtZE1MhDDU7geHW-jw0Cr0YU/edit#gid=1353351758";
    const next = withClientSheetsUrl(
      [ACOLAD_INVOICE_CLIENT, ROBBINS_INVOICE_CLIENT],
      ACOLAD_CLIENT_ID,
      example,
    );
    assert.equal(
      spreadsheetUrlForClient(next.find((c) => c.id === ACOLAD_CLIENT_ID)),
      example,
    );
    assert.equal(
      spreadsheetUrlForClient(next.find((c) => c.id === ROBBINS_CLIENT_ID)),
      "",
    );
    const kept = withClientSheetsUrl(
      next,
      ACOLAD_CLIENT_ID,
      "https://script.google.com/macros/s/abc/exec",
    );
    assert.equal(
      spreadsheetUrlForClient(kept.find((c) => c.id === ACOLAD_CLIENT_ID)),
      example,
    );
  });

  it("saving one client keeps the other client's webhook and spreadsheet", () => {
    const acoladHook = "https://script.google.com/macros/s/acolad/exec";
    const tonyHook = "https://script.google.com/macros/s/tony/exec";
    const acoladSheet =
      "https://docs.google.com/spreadsheets/d/acoladSheetId123/edit";
    const tonySheet =
      "https://docs.google.com/spreadsheets/d/tonySheetId456/edit";
    const seeded = withClientSheetsUrl(
      withClientSheetsUrl(
        withClientSheetsWebhook(
          withClientSheetsWebhook(
            [ACOLAD_INVOICE_CLIENT, ROBBINS_INVOICE_CLIENT],
            ACOLAD_CLIENT_ID,
            acoladHook,
          ),
          ROBBINS_CLIENT_ID,
          tonyHook,
        ),
        ACOLAD_CLIENT_ID,
        acoladSheet,
      ),
      ROBBINS_CLIENT_ID,
      tonySheet,
    );
    const { clients } = upsertInvoiceClient(seeded, {
      id: ACOLAD_CLIENT_ID,
      label: "Acolad",
      billTo: "Acolad updated",
      sheetsWebhook: acoladHook,
      sheetsUrl: acoladSheet,
    });
    assert.equal(
      clients.find((c) => c.id === ACOLAD_CLIENT_ID)?.sheetsWebhook,
      acoladHook,
    );
    assert.equal(
      spreadsheetUrlForClient(clients.find((c) => c.id === ACOLAD_CLIENT_ID)),
      acoladSheet,
    );
    assert.equal(
      clients.find((c) => c.id === ROBBINS_CLIENT_ID)?.sheetsWebhook,
      tonyHook,
    );
    assert.equal(
      spreadsheetUrlForClient(clients.find((c) => c.id === ROBBINS_CLIENT_ID)),
      tonySheet,
    );
  });

  it("keeps a saved spreadsheet URL when saving the client name", () => {
    const example =
      "https://docs.google.com/spreadsheets/d/1MuhmLSUMfhmfRYLvO26XtZE1MhDDU7geHW-jw0Cr0YU/edit#gid=1353351758";
    const seeded = withClientSheetsUrl(
      [ACOLAD_INVOICE_CLIENT],
      ACOLAD_CLIENT_ID,
      example,
    );
    const { client } = upsertInvoiceClient(seeded, {
      id: ACOLAD_CLIENT_ID,
      label: "Acolad",
      billTo: "Acolad updated",
    });
    assert.equal(client.sheetsUrl, example);
  });

  it("saves a webhook on one client without changing the other", () => {
    const next = withClientSheetsWebhook(
      [ACOLAD_INVOICE_CLIENT, ROBBINS_INVOICE_CLIENT],
      ACOLAD_CLIENT_ID,
      "https://script.google.com/macros/s/acolad/exec",
    );
    assert.equal(
      next.find((c) => c.id === ACOLAD_CLIENT_ID)?.sheetsWebhook,
      "https://script.google.com/macros/s/acolad/exec",
    );
    assert.equal(
      next.find((c) => c.id === ROBBINS_CLIENT_ID)?.sheetsWebhook,
      undefined,
    );
  });

  it("prefills Michail FROM fields when empty", () => {
    const filled = withDefaultInvoiceFrom({});
    assert.equal(filled.invoiceFromName, DEFAULT_INVOICE_FROM.fromName);
    assert.equal(filled.invoiceFromAddress, DEFAULT_INVOICE_FROM.fromAddress);
    assert.equal(filled.invoicePhone, DEFAULT_INVOICE_FROM.phone);
    assert.equal(filled.invoiceTaxId, DEFAULT_INVOICE_FROM.taxId);
    assert.equal(filled.invoiceAccountInfo, DEFAULT_INVOICE_FROM.accountInfo);
    assert.equal(invoiceFromNeedsSeed({}), true);
    assert.equal(invoiceFromNeedsSeed(filled), false);

    const kept = withDefaultInvoiceFrom({
      invoiceFromName: "Custom Name",
      invoicePhone: "555",
    });
    assert.equal(kept.invoiceFromName, "Custom Name");
    assert.equal(kept.invoicePhone, "555");
    assert.equal(kept.invoiceTaxId, DEFAULT_INVOICE_FROM.taxId);
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  mergeInvoiceClients,
  normalizeInvoiceClients,
  removeInvoiceClient,
  ROBBINS_CLIENT_ID,
  ROBBINS_INVOICE_CLIENT,
  seedClientsFromLegacy,
  upsertInvoiceClient,
} from "./invoiceClients.ts";

describe("invoiceClients", () => {
  it("always seeds Robbins Research when the directory is empty", () => {
    const clients = seedClientsFromLegacy({
      clients: [],
      label: "",
      billTo: "",
    });
    assert.equal(clients.length, 1);
    assert.equal(clients[0]?.id, ROBBINS_CLIENT_ID);
    assert.equal(clients[0]?.label, "Tony Robbins");
    assert.match(clients[0]?.billTo || "", /Robbins Research International/);
    assert.match(clients[0]?.billTo || "", /9051 Mira Mesa Blvd/);
  });

  it("keeps Robbins when seeding from matching legacy fields", () => {
    const clients = seedClientsFromLegacy({
      clients: [],
      label: "Tony Robbins",
      billTo: ROBBINS_INVOICE_CLIENT.billTo,
    });
    assert.equal(clients.length, 1);
    assert.equal(clients[0]?.id, ROBBINS_CLIENT_ID);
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
});

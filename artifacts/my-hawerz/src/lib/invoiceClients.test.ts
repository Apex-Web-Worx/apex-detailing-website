import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  mergeInvoiceClients,
  normalizeInvoiceClients,
  removeInvoiceClient,
  seedClientsFromLegacy,
  upsertInvoiceClient,
} from "./invoiceClients.ts";

describe("invoiceClients", () => {
  it("seeds one client from legacy label + billTo", () => {
    const clients = seedClientsFromLegacy({
      clients: [],
      label: "Tony Robbins",
      billTo: "Robbins Research International, Inc.\n9051 Mira Mesa Blvd",
    });
    assert.equal(clients.length, 1);
    assert.equal(clients[0]?.label, "Tony Robbins");
    assert.match(clients[0]?.billTo || "", /Robbins Research/);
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

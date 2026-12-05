/** Saved bill-to clients for invoice autofill. */

export type InvoiceClient = {
  id: string;
  /** Short label (sheet tab / picker), e.g. Tony Robbins */
  label: string;
  /** Full BILL TO block, one line per row */
  billTo: string;
};

export function newInvoiceClientId(): string {
  return `cli_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function normalizeInvoiceClient(raw: unknown): InvoiceClient | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const id = typeof o.id === "string" ? o.id.trim() : "";
  const label = typeof o.label === "string" ? o.label.trim() : "";
  const billTo = typeof o.billTo === "string" ? o.billTo.trim() : "";
  if (!id || !label) return null;
  return { id, label, billTo };
}

export function normalizeInvoiceClients(raw: unknown): InvoiceClient[] {
  if (!Array.isArray(raw)) return [];
  const out: InvoiceClient[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const c = normalizeInvoiceClient(item);
    if (!c || seen.has(c.id)) continue;
    seen.add(c.id);
    out.push(c);
  }
  return out.sort((a, b) => a.label.localeCompare(b.label));
}

/** Seed one client from legacy single bill-to fields when the directory is empty. */
export function seedClientsFromLegacy(opts: {
  clients: InvoiceClient[];
  label: string;
  billTo: string;
}): InvoiceClient[] {
  if (opts.clients.length) return opts.clients;
  const label = opts.label.trim();
  const billTo = opts.billTo.trim();
  if (!label && !billTo) return [];
  return [
    {
      id: newInvoiceClientId(),
      label: label || "Client",
      billTo,
    },
  ];
}

/** Union clients by id; prefer the side with more billTo / newer label when both exist. */
export function mergeInvoiceClients(
  local: InvoiceClient[],
  cloud: InvoiceClient[],
): InvoiceClient[] {
  const map = new Map<string, InvoiceClient>();
  for (const c of cloud) map.set(c.id, c);
  for (const c of local) {
    const prev = map.get(c.id);
    if (!prev) {
      map.set(c.id, c);
      continue;
    }
    const preferLocal =
      (c.billTo.length > prev.billTo.length) ||
      (c.billTo.length === prev.billTo.length && c.label.length >= prev.label.length);
    map.set(c.id, preferLocal ? { ...prev, ...c } : { ...c, ...prev });
  }
  return [...map.values()].sort((a, b) => a.label.localeCompare(b.label));
}

export function upsertInvoiceClient(
  clients: InvoiceClient[],
  patch: { id?: string; label: string; billTo: string },
): { clients: InvoiceClient[]; client: InvoiceClient } {
  const label = patch.label.trim();
  const billTo = patch.billTo.trim();
  if (!label) {
    throw new Error("Client needs a name");
  }
  const id = patch.id?.trim() || newInvoiceClientId();
  const client: InvoiceClient = { id, label, billTo };
  const without = clients.filter((c) => c.id !== id);
  // Also replace by same label (case-insensitive) so Save updates Tony Robbins.
  const deduped = without.filter(
    (c) => c.label.toLowerCase() !== label.toLowerCase(),
  );
  return {
    clients: normalizeInvoiceClients([...deduped, client]),
    client,
  };
}

export function removeInvoiceClient(
  clients: InvoiceClient[],
  id: string,
): InvoiceClient[] {
  return clients.filter((c) => c.id !== id);
}

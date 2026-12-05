/** Saved bill-to clients for invoice autofill. */

export type InvoiceClient = {
  id: string;
  /** Short label (sheet tab / picker), e.g. Tony Robbins */
  label: string;
  /** Full BILL TO block, one line per row */
  billTo: string;
};

/** Stable built-in client from Michail’s Robbins Research invoice template. */
export const ROBBINS_CLIENT_ID = "cli_robbins_research";

export const ROBBINS_INVOICE_CLIENT: InvoiceClient = {
  id: ROBBINS_CLIENT_ID,
  label: "Tony Robbins",
  billTo:
    "Robbins Research International, Inc.\n9051 Mira Mesa Blvd, San Diego, CA 92196",
};

/**
 * Michail’s FROM / payee block from the same invoice template.
 * Always the same for now — prefill empty settings so invoices are ready.
 */
export const DEFAULT_INVOICE_FROM = {
  fromName: "Michail Gurov",
  fromAddress: "1114 E Lakota st, Nixa, MO 65714",
  phone: "(417) 527-6165",
  taxId: "84-4805066",
  accountInfo: "BANK AGCU 286582740 : 1900023943007, Michail Gurov",
} as const;

/** Prefer an existing non-empty value; otherwise the built-in FROM default. */
export function withDefaultInvoiceFrom(fields: {
  invoiceFromName?: string;
  invoiceFromAddress?: string;
  invoicePhone?: string;
  invoiceTaxId?: string;
  invoiceAccountInfo?: string;
}): {
  invoiceFromName: string;
  invoiceFromAddress: string;
  invoicePhone: string;
  invoiceTaxId: string;
  invoiceAccountInfo: string;
} {
  const pick = (value: string | undefined, fallback: string) =>
    (value || "").trim() || fallback;
  return {
    invoiceFromName: pick(fields.invoiceFromName, DEFAULT_INVOICE_FROM.fromName),
    invoiceFromAddress: pick(
      fields.invoiceFromAddress,
      DEFAULT_INVOICE_FROM.fromAddress,
    ),
    invoicePhone: pick(fields.invoicePhone, DEFAULT_INVOICE_FROM.phone),
    invoiceTaxId: pick(fields.invoiceTaxId, DEFAULT_INVOICE_FROM.taxId),
    invoiceAccountInfo: pick(
      fields.invoiceAccountInfo,
      DEFAULT_INVOICE_FROM.accountInfo,
    ),
  };
}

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

/**
 * Ensure Robbins Research is available, and seed from legacy label/billTo
 * when the directory is otherwise empty.
 */
export function seedClientsFromLegacy(opts: {
  clients: InvoiceClient[];
  label: string;
  billTo: string;
}): InvoiceClient[] {
  let clients = [...opts.clients];
  const hasRobbins = clients.some(
    (c) =>
      c.id === ROBBINS_CLIENT_ID ||
      /robbins/i.test(c.label) ||
      /robbins research/i.test(c.billTo),
  );
  if (!hasRobbins) {
    clients = [ROBBINS_INVOICE_CLIENT, ...clients];
  }

  if (clients.length === 1 && clients[0]?.id === ROBBINS_CLIENT_ID) {
    const label = opts.label.trim();
    const billTo = opts.billTo.trim();
    // Legacy fields for a different client → keep Robbins + add that one.
    if (
      label &&
      !/tony robbins/i.test(label) &&
      !/robbins/i.test(label)
    ) {
      clients = normalizeInvoiceClients([
        ROBBINS_INVOICE_CLIENT,
        {
          id: newInvoiceClientId(),
          label,
          billTo,
        },
      ]);
    } else if (billTo && billTo.length > (clients[0]?.billTo.length || 0)) {
      // Prefer a richer Robbins bill-to already typed in the app.
      clients = [
        {
          ...ROBBINS_INVOICE_CLIENT,
          billTo: /robbins/i.test(billTo) ? billTo : ROBBINS_INVOICE_CLIENT.billTo,
          label: label || ROBBINS_INVOICE_CLIENT.label,
        },
      ];
    }
  }

  return normalizeInvoiceClients(clients);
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

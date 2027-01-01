/** Saved bill-to clients for invoice autofill. */

/** Flat $/day schedule by hours worked (Tony Robbins template). */
export type InvoiceRateSchedule = {
  /** Travel / fly-in / fly-out day */
  travel: number;
  /** Worked day under 10 hours */
  under10: number;
  /** Worked day 10h up to (but not) 14h */
  over10: number;
  /** Worked day 14h+ */
  over14: number;
};

export type InvoiceClient = {
  id: string;
  /** Short label (sheet tab / picker), e.g. Tony Robbins */
  label: string;
  /** Full BILL TO block, one line per row */
  billTo: string;
  /** Optional per-client day rates; Robbins always has the template schedule. */
  rates?: InvoiceRateSchedule;
  /**
   * Apps Script web-app URL for this client's invoice workbook.
   * Empty on Tony Robbins falls back to settings.invoiceSheetsWebhook.
   */
  sheetsWebhook?: string;
  /**
   * Google Sheets workbook URL the user can open from the app.
   * Separate from the webhook — the /exec URL cannot be turned into a sheet link.
   */
  sheetsUrl?: string;
};

/** Stable built-in client from Michail’s Robbins Research invoice template. */
export const ROBBINS_CLIENT_ID = "cli_robbins_research";

/** Tony Robbins day-rate schedule from Michail’s invoice template. */
export const ROBBINS_RATE_SCHEDULE: InvoiceRateSchedule = {
  travel: 225,
  under10: 450,
  over10: 650,
  over14: 850,
};

export const ROBBINS_INVOICE_CLIENT: InvoiceClient = {
  id: ROBBINS_CLIENT_ID,
  label: "Tony Robbins",
  billTo:
    "Robbins Research International, Inc.\n9051 Mira Mesa Blvd, San Diego, CA 92196",
  rates: { ...ROBBINS_RATE_SCHEDULE },
};

/** Stable built-in Acolad payer for virtual + Acolad onsite days. */
export const ACOLAD_CLIENT_ID = "cli_acolad";

export const ACOLAD_INVOICE_CLIENT: InvoiceClient = {
  id: ACOLAD_CLIENT_ID,
  label: "Acolad",
  billTo: "Acolad",
};

export function normalizeRateSchedule(
  raw: unknown,
): InvoiceRateSchedule | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const o = raw as Record<string, unknown>;
  const num = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : null;
  const travel = num(o.travel);
  const under10 = num(o.under10);
  const over10 = num(o.over10);
  const over14 = num(o.over14);
  if (
    travel === null ||
    under10 === null ||
    over10 === null ||
    over14 === null
  ) {
    return undefined;
  }
  return { travel, under10, over10, over14 };
}

export function normalizeSheetsWebhook(raw: unknown): string {
  return typeof raw === "string" ? raw.trim() : "";
}

/**
 * Keep a pasted Google Sheets URL when it is a real workbook link.
 * Accepts docs.google.com/spreadsheets/d/<id>/… (edit, gid, usp, /u/N/).
 * Rejects webhooks, Docs, Drive, and any non-Sheets URL.
 */
export function normalizeSpreadsheetUrl(raw: unknown): string {
  if (typeof raw !== "string") return "";
  let trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^docs\.google\.com\//i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return "";
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
  if (parsed.hostname.toLowerCase() !== "docs.google.com") return "";
  if (
    !/^\/spreadsheets(?:\/u\/\d+)?\/d\/(?:e\/)?[A-Za-z0-9_-]+(?:\/|$)/.test(
      parsed.pathname,
    )
  ) {
    return "";
  }
  return trimmed;
}

export function isRobbinsInvoiceClient(
  client: Pick<InvoiceClient, "id" | "label" | "billTo">,
): boolean {
  return (
    client.id === ROBBINS_CLIENT_ID ||
    /tony robbins/i.test(client.label) ||
    /robbins research/i.test(client.billTo) ||
    /robbins/i.test(client.label)
  );
}

/**
 * Webhook used for Add tab. Acolad never inherits the legacy Tony URL.
 * Tony Robbins / existing installs keep invoiceSheetsWebhook until a
 * per-client URL is pasted.
 */
export function sheetsWebhookForClient(
  client: Pick<InvoiceClient, "id" | "label" | "billTo" | "sheetsWebhook"> | null | undefined,
  legacyWebhook: string | undefined,
): string {
  const own = normalizeSheetsWebhook(client?.sheetsWebhook);
  if (own) return own;
  if (!client || isRobbinsInvoiceClient(client)) {
    return normalizeSheetsWebhook(legacyWebhook);
  }
  return "";
}

/** Copy the legacy single webhook onto Tony Robbins when that client has none. */
export function attachLegacyRobbinsWebhook(
  clients: InvoiceClient[],
  legacyWebhook: string | undefined,
): InvoiceClient[] {
  const legacy = normalizeSheetsWebhook(legacyWebhook);
  if (!legacy) return clients;
  return clients.map((c) => {
    if (!isRobbinsInvoiceClient(c)) return c;
    if (normalizeSheetsWebhook(c.sheetsWebhook)) return c;
    return { ...c, sheetsWebhook: legacy };
  });
}

export function withClientSheetsWebhook(
  clients: InvoiceClient[],
  clientId: string,
  webhook: string,
): InvoiceClient[] {
  const id = clientId.trim();
  const nextHook = normalizeSheetsWebhook(webhook);
  return clients.map((c) => {
    if (c.id !== id) return c;
    if (!nextHook) {
      const { sheetsWebhook: _drop, ...rest } = c;
      return rest;
    }
    return { ...c, sheetsWebhook: nextHook };
  });
}

export function spreadsheetUrlForClient(
  client: Pick<InvoiceClient, "sheetsUrl"> | null | undefined,
): string {
  return normalizeSpreadsheetUrl(client?.sheetsUrl);
}

export function withClientSheetsUrl(
  clients: InvoiceClient[],
  clientId: string,
  url: string,
): InvoiceClient[] {
  const id = clientId.trim();
  const trimmed = typeof url === "string" ? url.trim() : "";
  const nextUrl = trimmed ? normalizeSpreadsheetUrl(trimmed) : "";
  // Invalid paste must not wipe a previously saved workbook link.
  if (trimmed && !nextUrl) return clients;
  return clients.map((c) => {
    if (c.id !== id) return c;
    if (!nextUrl) {
      const { sheetsUrl: _drop, ...rest } = c;
      return rest;
    }
    return { ...c, sheetsUrl: nextUrl };
  });
}

/** Robbins (and any Tony Robbins label) always keep the template rates. */
export function withClientRates(client: InvoiceClient): InvoiceClient {
  const isRobbins = isRobbinsInvoiceClient(client);
  const rates =
    normalizeRateSchedule(client.rates) ||
    (isRobbins ? { ...ROBBINS_RATE_SCHEDULE } : undefined);
  const sheetsWebhook = normalizeSheetsWebhook(client.sheetsWebhook);
  const sheetsUrl = normalizeSpreadsheetUrl(client.sheetsUrl);
  const next: InvoiceClient = rates
    ? { ...client, rates }
    : { ...client, rates: undefined };
  if (sheetsWebhook) next.sheetsWebhook = sheetsWebhook;
  else delete next.sheetsWebhook;
  if (sheetsUrl) next.sheetsUrl = sheetsUrl;
  else delete next.sheetsUrl;
  return next;
}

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

/** True when any FROM / payee field is still blank (needs template seed). */
export function invoiceFromNeedsSeed(fields: {
  invoiceFromName?: string;
  invoiceFromAddress?: string;
  invoicePhone?: string;
  invoiceTaxId?: string;
  invoiceAccountInfo?: string;
}): boolean {
  return (
    !(fields.invoiceFromName || "").trim() ||
    !(fields.invoiceFromAddress || "").trim() ||
    !(fields.invoicePhone || "").trim() ||
    !(fields.invoiceTaxId || "").trim() ||
    !(fields.invoiceAccountInfo || "").trim()
  );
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
  const sheetsWebhook = normalizeSheetsWebhook(o.sheetsWebhook);
  const sheetsUrl = normalizeSpreadsheetUrl(o.sheetsUrl);
  return withClientRates({
    id,
    label,
    billTo,
    rates: normalizeRateSchedule(o.rates),
    ...(sheetsWebhook ? { sheetsWebhook } : {}),
    ...(sheetsUrl ? { sheetsUrl } : {}),
  });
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

  const hasAcolad = clients.some(
    (c) => c.id === ACOLAD_CLIENT_ID || /^acolad$/i.test(c.label),
  );
  if (!hasAcolad) {
    clients = [...clients, ACOLAD_INVOICE_CLIENT];
  }

  return normalizeInvoiceClients(clients).map(withClientRates);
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
    const merged = preferLocal ? { ...prev, ...c } : { ...c, ...prev };
    const localHook = normalizeSheetsWebhook(c.sheetsWebhook);
    const cloudHook = normalizeSheetsWebhook(prev.sheetsWebhook);
    const sheetsWebhook = preferLocal
      ? localHook || cloudHook
      : cloudHook || localHook;
    const localUrl = normalizeSpreadsheetUrl(c.sheetsUrl);
    const cloudUrl = normalizeSpreadsheetUrl(prev.sheetsUrl);
    const sheetsUrl = preferLocal ? localUrl || cloudUrl : cloudUrl || localUrl;
    map.set(c.id, {
      ...merged,
      rates:
        normalizeRateSchedule(c.rates) ||
        normalizeRateSchedule(prev.rates) ||
        merged.rates,
      ...(sheetsWebhook ? { sheetsWebhook } : {}),
      ...(sheetsUrl ? { sheetsUrl } : {}),
    });
  }
  return [...map.values()]
    .map((c) => {
      const next = withClientRates(c);
      if (!normalizeSheetsWebhook(next.sheetsWebhook)) {
        delete next.sheetsWebhook;
      }
      if (!normalizeSpreadsheetUrl(next.sheetsUrl)) {
        delete next.sheetsUrl;
      }
      return next;
    })
    .sort((a, b) => a.label.localeCompare(b.label));
}

export function upsertInvoiceClient(
  clients: InvoiceClient[],
  patch: {
    id?: string;
    label: string;
    billTo: string;
    rates?: InvoiceRateSchedule;
    sheetsWebhook?: string;
    sheetsUrl?: string;
  },
): { clients: InvoiceClient[]; client: InvoiceClient } {
  const label = patch.label.trim();
  const billTo = patch.billTo.trim();
  if (!label) {
    throw new Error("Client needs a name");
  }
  const id = patch.id?.trim() || newInvoiceClientId();
  const existing = clients.find((c) => c.id === id);
  const sheetsWebhook =
    patch.sheetsWebhook !== undefined
      ? normalizeSheetsWebhook(patch.sheetsWebhook)
      : normalizeSheetsWebhook(existing?.sheetsWebhook);
  const sheetsUrl =
    patch.sheetsUrl !== undefined
      ? patch.sheetsUrl.trim() === ""
        ? ""
        : normalizeSpreadsheetUrl(patch.sheetsUrl) ||
          normalizeSpreadsheetUrl(existing?.sheetsUrl)
      : normalizeSpreadsheetUrl(existing?.sheetsUrl);
  const client = withClientRates({
    id,
    label,
    billTo,
    rates:
      normalizeRateSchedule(patch.rates) ||
      normalizeRateSchedule(existing?.rates),
    ...(sheetsWebhook ? { sheetsWebhook } : {}),
    ...(sheetsUrl ? { sheetsUrl } : {}),
  });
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

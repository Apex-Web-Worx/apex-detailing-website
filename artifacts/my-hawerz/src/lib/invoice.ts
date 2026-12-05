/** Build client invoices matching the hawerz day-rate table layout. */
import {
  daySplit,
  type EventDay,
  type HourEvent,
} from "./hours";

export type InvoiceExpense = {
  id: string;
  label: string;
  amount: number;
};

export type InvoiceRates = {
  /** Flat rate per worked day (sample: $650). */
  dayRate: number;
  /** Flat rate per travel day (sample: $225). */
  travelRate: number;
  currency?: string;
};

export type InvoiceMeta = {
  accountInfo: string;
  payeeName?: string;
  eventName?: string;
  phone?: string;
  taxId?: string;
  billTo?: string;
  invoiceNo?: number;
  clientLabel?: string;
};

export type InvoiceLine = {
  id: string;
  /** e.g. "Nov 3" or "Nov 2&10" */
  dateLabel: string;
  /** e.g. "Travel days" or "11h45min" */
  description: string;
  /** Optional hours column (often blank in the sample). */
  hoursLabel: string;
  rate: number;
  total: number;
  kind: "travel" | "work" | "expense";
};

export type InvoiceDoc = {
  lines: InvoiceLine[];
  grandTotal: number;
  currency: string;
  accountInfo: string;
  payeeName: string;
  eventName: string;
  phone: string;
  taxId: string;
  billTo: string;
  invoiceNo: number;
  /** Google Sheets tab title, e.g. "November 2026 Tony Robbins". */
  sheetTabName: string;
};

/** Payload posted to the user's Apps Script (one workbook, new tab per invoice). */
export type SheetsInvoicePayload = {
  tabName: string;
  phone: string;
  taxId: string;
  billTo: string[];
  invoiceNo: number;
  projectTitle: string;
  accountInfo: string;
  currency: string;
  grandTotal: number;
  lines: Array<{
    dateLabel: string;
    description: string;
    hoursLabel: string;
    rate: number | null;
    total: number;
    kind: InvoiceLine["kind"];
  }>;
};

/** Invoice-style duration: 11h45min / 12h / 14.2h when fractional. */
export function formatInvoiceDuration(ms: number): string {
  const totalMin = Math.max(0, Math.round(ms / 60_000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (m === 0) return `${h}h`;
  // Prefer compact sample style "11h45min"
  return `${h}h${String(m).padStart(2, "0")}min`;
}

export function formatMoney(amount: number, currency = "USD"): string {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `$${amount.toFixed(2)}`;
  }
}

function monthDayLabel(isoDate: string | null | undefined, fallbackIso?: string | null): string {
  const raw = (isoDate || fallbackIso || "").slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!m) return "—";
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function dayWorkMs(day: EventDay, now: Date, timeZone?: string | null): number {
  if (!day.startedAt) return 0;
  return daySplit(day, now, timeZone).totalMs;
}

/**
 * Build invoice rows like the sample:
 * - one combined Travel days row for fly-in/out days
 * - one row per worked day (hours in description, flat day rate)
 * - expense rows
 */
export function buildInvoiceDoc(
  event: HourEvent,
  rates: InvoiceRates,
  meta: InvoiceMeta,
  opts: {
    now?: Date;
    timeZone?: string | null;
    expenses?: InvoiceExpense[];
  } = {},
): InvoiceDoc {
  const now = opts.now ?? new Date();
  const tz = opts.timeZone ?? event.workplaceTimeZone;
  const currency = rates.currency || "USD";
  const dayRate = Math.max(0, Number(rates.dayRate) || 0);
  const travelRate = Math.max(0, Number(rates.travelRate) || 0);
  const lines: InvoiceLine[] = [];

  const days = [...(event.days || [])].sort((a, b) => {
    const ak = a.calendarDate || a.startedAt || "";
    const bk = b.calendarDate || b.startedAt || "";
    return ak.localeCompare(bk);
  });

  const travelDays = days.filter((d) => d.flyIn || d.flyOut);
  if (travelDays.length > 0 && travelRate > 0) {
    const labels = travelDays.map((d) =>
      monthDayLabel(d.calendarDate, d.startedAt),
    );
    lines.push({
      id: `travel_${travelDays.map((d) => d.id).join("_")}`,
      dateLabel: combineDateLabels(labels),
      description: "Travel days",
      hoursLabel: "",
      rate: travelRate,
      total: travelRate * travelDays.length,
      kind: "travel",
    });
  }

  for (const day of days) {
    // Travel days are billed as the flat travel row (sample layout).
    if (day.flyIn || day.flyOut) continue;
    const ms = dayWorkMs(day, now, tz);
    if (ms <= 0) continue;
    const rate =
      typeof day.invoiceRate === "number" && day.invoiceRate >= 0
        ? day.invoiceRate
        : dayRate;
    lines.push({
      id: `work_${day.id}`,
      dateLabel: monthDayLabel(day.calendarDate, day.startedAt),
      description: formatInvoiceDuration(ms),
      hoursLabel: "",
      rate,
      total: rate,
      kind: "work",
    });
  }

  for (const exp of opts.expenses || event.invoiceExpenses || []) {
    const amount = Math.max(0, Number(exp.amount) || 0);
    if (!exp.label?.trim() && amount <= 0) continue;
    lines.push({
      id: exp.id || `exp_${lines.length}`,
      dateLabel: "",
      description: exp.label.trim() || "Expense",
      hoursLabel: "",
      rate: amount,
      total: amount,
      kind: "expense",
    });
  }

  const grandTotal = lines.reduce((n, l) => n + l.total, 0);
  const eventName = meta.eventName || event.name;
  const clientLabel =
    (meta.clientLabel || "").trim() || eventName || "Invoice";
  const invoiceNo =
    typeof meta.invoiceNo === "number" && meta.invoiceNo > 0
      ? Math.floor(meta.invoiceNo)
      : 1;
  return {
    lines,
    grandTotal,
    currency,
    accountInfo: meta.accountInfo.trim(),
    payeeName: (meta.payeeName || "").trim(),
    eventName,
    phone: (meta.phone || "").trim(),
    taxId: (meta.taxId || "").trim(),
    billTo: (meta.billTo || "").trim(),
    invoiceNo,
    sheetTabName: buildSheetTabName(event, clientLabel),
  };
}

/** "November 2026 Tony Robbins" from event dates + client label. */
export function buildSheetTabName(
  event: HourEvent,
  clientLabel: string,
): string {
  const label = clientLabel.trim() || event.name || "Invoice";
  const iso =
    (event.rangeStart ||
      event.days.find((d) => d.calendarDate)?.calendarDate ||
      event.days.find((d) => d.startedAt)?.startedAt ||
      ""
    ).slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return label.slice(0, 80);
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
  const monthYear = d.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
  return `${monthYear} ${label}`.slice(0, 90);
}

export function buildSheetsInvoicePayload(doc: InvoiceDoc): SheetsInvoicePayload {
  return {
    tabName: doc.sheetTabName,
    phone: doc.phone,
    taxId: doc.taxId,
    billTo: doc.billTo
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean),
    invoiceNo: doc.invoiceNo,
    projectTitle: "PROJECT DETAILS",
    accountInfo: doc.accountInfo,
    currency: doc.currency,
    grandTotal: doc.grandTotal,
    lines: doc.lines.map((l) => ({
      dateLabel: l.dateLabel,
      description: l.description,
      hoursLabel: l.hoursLabel,
      rate: l.kind === "expense" ? null : l.rate,
      total: l.total,
      kind: l.kind,
    })),
  };
}

function combineDateLabels(labels: string[]): string {
  if (labels.length === 0) return "";
  if (labels.length === 1) return labels[0]!;
  // ["Nov 2", "Nov 10"] → "Nov 2&10"
  const parts = labels.map((l) => {
    const m = /^([A-Za-z]+)\s+(\d+)/.exec(l.trim());
    return m ? { mon: m[1]!, day: m[2]! } : null;
  });
  if (parts.every((p) => p && p.mon === parts[0]!.mon)) {
    return `${parts[0]!.mon} ${parts.map((p) => p!.day).join("&")}`;
  }
  return labels.join(", ");
}

/** Plain text for copy/paste. */
export function formatInvoiceText(doc: InvoiceDoc): string {
  const rows = doc.lines.map((l) => {
    const rate =
      l.kind === "expense" ? "" : formatMoney(l.rate, doc.currency);
    return `${l.dateLabel}\t${l.description}\t${l.hoursLabel}\t${rate}\t${formatMoney(l.total, doc.currency)}`;
  });
  const billTo = doc.billTo
    ? ["BILL TO", ...doc.billTo.split(/\r?\n/).filter(Boolean), ""]
    : [];
  return [
    doc.phone,
    doc.taxId ? `Federal Tax ID - ${doc.taxId}` : "",
    `INVOICE NO. ${doc.invoiceNo}`,
    "",
    ...billTo,
    "PROJECT DETAILS",
    "Date\tDESCRIPTION OF WORK\tHours\tRATE\tTOTAL",
    ...rows,
    "",
    `TOTAL\t${formatMoney(doc.grandTotal, doc.currency)}`,
    doc.accountInfo ? `Account information: ${doc.accountInfo}` : "",
    "",
    "THANK YOU",
  ]
    .filter((line, i, arr) => !(line === "" && arr[i - 1] === ""))
    .join("\n");
}

/** Printable HTML matching the Google Sheets invoice layout. */
export function formatInvoiceHtml(doc: InvoiceDoc): string {
  const money = (n: number) => formatMoney(n, doc.currency);
  const bodyRows = doc.lines
    .map(
      (l) => `
      <tr>
        <td>${escapeHtml(l.dateLabel)}</td>
        <td class="desc">${escapeHtml(l.description)}</td>
        <td class="num">${escapeHtml(l.hoursLabel)}</td>
        <td class="num">${l.kind === "expense" ? "" : money(l.rate)}</td>
        <td class="num total-col">${money(l.total)}</td>
      </tr>`,
    )
    .join("");
  const billToHtml = doc.billTo
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => escapeHtml(l))
    .join("<br/>");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Invoice — ${escapeHtml(doc.sheetTabName || doc.eventName || "hawerz")}</title>
  <style>
    :root { color-scheme: light; }
    body { font-family: "Segoe UI", Helvetica, Arial, sans-serif; margin: 32px; color: #222; background: #fff; }
    .top { display: flex; justify-content: space-between; gap: 24px; max-width: 720px; margin-bottom: 18px; }
    .meta { font-size: 13px; line-height: 1.45; }
    .invoice-no { font-size: 15px; font-weight: 700; white-space: nowrap; }
    .bill-to { margin: 0 0 18px; max-width: 720px; font-size: 13px; line-height: 1.45; }
    .bill-to strong { display: block; letter-spacing: 0.04em; margin-bottom: 4px; }
    h2 { font-size: 14px; font-weight: 700; letter-spacing: 0.06em; margin: 0 0 10px; }
    table { border-collapse: collapse; width: 100%; max-width: 720px; }
    th, td { border: 1px solid #c8c8c8; padding: 8px 10px; font-size: 14px; vertical-align: middle; }
    th { font-weight: 600; text-align: center; background: #fafafa; }
    td.desc { text-align: left; }
    td.num, th.num { text-align: right; }
    .total-col { background: #c5d39a; font-weight: 600; }
    .footer { margin-top: 18px; max-width: 720px; display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; }
    .account { font-size: 13px; max-width: 55%; line-height: 1.4; }
    .grand { display: flex; align-items: stretch; margin-left: auto; }
    .grand .label { background: #e8e4dc; border: 1px solid #c8c8c8; padding: 10px 28px; font-weight: 700; letter-spacing: 0.04em; }
    .grand .value { background: #7f9e45; color: #111; border: 1px solid #c8c8c8; border-left: none; padding: 10px 18px; font-weight: 700; min-width: 7rem; text-align: right; }
    .thanks { margin-top: 48px; text-align: center; font-size: 28px; font-weight: 800; letter-spacing: 0.06em; }
    @media print {
      body { margin: 12mm; }
      .no-print { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="top">
    <div class="meta">
      ${doc.phone ? `${escapeHtml(doc.phone)}<br/>` : ""}
      ${doc.taxId ? `Federal Tax ID - ${escapeHtml(doc.taxId)}` : ""}
    </div>
    <div class="invoice-no">INVOICE NO. ${doc.invoiceNo}</div>
  </div>
  ${
    billToHtml
      ? `<div class="bill-to"><strong>BILL TO</strong>${billToHtml}</div>`
      : ""
  }
  <h2>PROJECT DETAILS</h2>
  <table>
    <thead>
      <tr>
        <th style="width:18%"></th>
        <th>DESCRIPTION OF WORK</th>
        <th class="num" style="width:12%">Hours</th>
        <th class="num" style="width:14%">RATE</th>
        <th class="num" style="width:16%">TOTAL</th>
      </tr>
    </thead>
    <tbody>
      ${bodyRows}
    </tbody>
  </table>
  <div class="footer">
    <div class="account">${
      doc.accountInfo
        ? `Account information: ${escapeHtml(doc.accountInfo)}`
        : ""
    }</div>
    <div class="grand">
      <div class="label">TOTAL</div>
      <div class="value">${money(doc.grandTotal)}</div>
    </div>
  </div>
  <div class="thanks">THANK YOU</div>
</body>
</html>`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function openInvoicePrintWindow(doc: InvoiceDoc): boolean {
  const html = formatInvoiceHtml(doc);
  const w = window.open("", "_blank", "noopener,noreferrer");
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  // Give layout a beat, then print.
  window.setTimeout(() => {
    try {
      w.focus();
      w.print();
    } catch {
      /* ignore */
    }
  }, 250);
  return true;
}

export function downloadInvoiceHtml(doc: InvoiceDoc): boolean {
  const html = formatInvoiceHtml(doc);
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const slug = (doc.eventName || "invoice")
    .toLowerCase()
    .replace(/\s+/g, "-")
    .slice(0, 40);
  a.download = `hawerz-invoice-${slug}.html`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return true;
}

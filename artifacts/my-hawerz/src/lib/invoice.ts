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
  return {
    lines,
    grandTotal,
    currency,
    accountInfo: meta.accountInfo.trim(),
    payeeName: (meta.payeeName || "").trim(),
    eventName: meta.eventName || event.name,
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
  const rows = doc.lines.map(
    (l) =>
      `${l.dateLabel}\t${l.description}\t${l.hoursLabel}\t${formatMoney(l.rate, doc.currency)}\t${formatMoney(l.total, doc.currency)}`,
  );
  return [
    doc.eventName ? `Invoice — ${doc.eventName}` : "Invoice",
    "",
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

/** Printable HTML matching the sample table (green TOTAL column). */
export function formatInvoiceHtml(doc: InvoiceDoc): string {
  const money = (n: number) => formatMoney(n, doc.currency);
  const bodyRows = doc.lines
    .map(
      (l) => `
      <tr>
        <td>${escapeHtml(l.dateLabel)}</td>
        <td class="desc">${escapeHtml(l.description)}</td>
        <td class="num">${escapeHtml(l.hoursLabel)}</td>
        <td class="num">${money(l.rate)}</td>
        <td class="num total-col">${money(l.total)}</td>
      </tr>`,
    )
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Invoice — ${escapeHtml(doc.eventName || "hawerz")}</title>
  <style>
    :root { color-scheme: light; }
    body { font-family: "Segoe UI", Helvetica, Arial, sans-serif; margin: 32px; color: #222; background: #fff; }
    h1 { font-size: 18px; font-weight: 600; margin: 0 0 20px; }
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
  <h1>${escapeHtml(doc.eventName || "Invoice")}</h1>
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

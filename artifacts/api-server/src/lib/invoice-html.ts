import type { InvoiceSnapshot } from "@workspace/db";
import { logoDataUrl } from "./invoice-logo";
import type { InvoiceXlsxLogos } from "./invoice-xlsx";

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function money(cents: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    cents / 100,
  );
}

export function invoiceClientName(doc: InvoiceSnapshot): string {
  const labeled = (doc.clientLabel || "").trim();
  if (labeled) return labeled;
  return (
    (doc.billTo || "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean) || ""
  );
}

function logoImg(
  src: string,
  alt: string,
  className: string,
  width: number,
  height: number,
): string {
  if (!src) return "";
  return `<img class="${className}" src="${src}" alt="${escapeHtml(alt)}" width="${width}" height="${height}" />`;
}

/** Printable invoice preview with Apex, Cerakote, and Pro Team marks. */
export function formatInvoiceHtml(
  doc: InvoiceSnapshot,
  logos: InvoiceXlsxLogos = {},
): string {
  const rows = doc.lines
    .map(
      (l) => `<tr>
        <td class="date">${escapeHtml(l.dateLabel)}</td>
        <td>${escapeHtml(l.description)}</td>
        <td class="num hours">${escapeHtml(l.hoursLabel)}</td>
        <td class="num">${money(l.rateCents)}</td>
        <td class="num total">${money(l.totalCents)}</td>
      </tr>`,
    )
    .join("");
  const mobileLines = doc.lines
    .map(
      (l) => `<div class="line">
        <div>
          <div class="line-desc">${escapeHtml(l.description)}</div>
          <div class="line-date">${escapeHtml(l.dateLabel)}${l.hoursLabel ? ` · ${escapeHtml(l.hoursLabel)}` : ""}</div>
        </div>
        <div class="line-total">${money(l.totalCents)}</div>
      </div>`,
    )
    .join("");
  const from = [
    doc.fromName,
    ...doc.fromAddress.split(/\r?\n/).filter(Boolean),
    doc.phone,
    doc.taxId ? `Federal Tax ID - ${doc.taxId}` : "",
  ]
    .filter(Boolean)
    .map(escapeHtml)
    .join("<br/>");
  const billTo = doc.billTo
    .split(/\r?\n/)
    .filter(Boolean)
    .map(escapeHtml)
    .join("<br/>");
  const clientName = invoiceClientName(doc);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Invoice #${doc.invoiceNo}</title>
  <style>
    body { font-family: Helvetica, Arial, sans-serif; margin: 36px; color: #1a1a1a; background: #fff; }
    .brand { display: flex; gap: 14px; align-items: center; margin-bottom: 18px; flex-wrap: wrap; }
    img { max-width: 100%; height: auto; }
    .brand img.apex { width: 84px; height: 98px; object-fit: contain; }
    .certs { display: flex; gap: 12px; align-items: center; margin-left: auto; }
    .certs img { height: 64px; width: auto; max-width: 180px; object-fit: contain; background: transparent; }
    .brand .name { font-size: 18px; font-weight: 700; }
    .brand .tag { font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; color: #666; }
    .top { display: flex; justify-content: space-between; gap: 24px; }
    .meta { text-align: center; min-width: 180px; }
    .meta .date { padding: 8px 0; border-top: 1px solid #bbb; border-bottom: 1px solid #bbb; }
    .meta .no { padding: 8px 0; border-bottom: 1px solid #bbb; font-weight: 700; }
    .client { font-size: 18px; font-weight: 700; margin: 12px 0 4px; }
    h2 { font-size: 13px; letter-spacing: 0.08em; }
    .table-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; }
    table { border-collapse: collapse; width: 100%; }
    th, td { border: 1px solid #c9c9c9; padding: 8px 10px; font-size: 13px; }
    th { background: #f7f7f7; }
    td.num, th.num { text-align: right; }
    td.total { background: #d5dfb8; font-weight: 600; }
    .footer { margin-top: 16px; display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .grand { display: flex; }
    .grand .label { background: #e6e2d8; border: 1px solid #c9c9c9; padding: 10px 22px; font-weight: 700; }
    .grand .value { background: #8fad4f; border: 1px solid #c9c9c9; border-left: none; padding: 10px 16px; font-weight: 700; }
    .thanks { margin-top: 48px; text-align: center; font-size: 26px; font-weight: 800; letter-spacing: 0.08em; }
    .lines-mobile { display: none; }
    .account { overflow-wrap: anywhere; word-break: break-word; }
    @media print {
      body { margin: 12mm; background: #fff; }
      .thanks { margin-top: 28px; }
      .table-wrap { display: block !important; }
      .lines-mobile { display: none !important; }
    }
    @media (max-width: 640px) {
      body { margin: 14px; padding-bottom: 24px; }
      .brand img.apex { width: 64px; height: 74px; }
      .certs img { height: 48px; }
      .certs { margin-left: 0; width: 100%; }
      .top { flex-direction: column; gap: 12px; }
      .meta { text-align: left; min-width: 0; }
      .table-wrap { display: none; }
      .lines-mobile { display: block; border: 1px solid #c9c9c9; }
      .line { display: flex; justify-content: space-between; gap: 12px; padding: 10px; border-bottom: 1px solid #e5e5e5; }
      .line:last-child { border-bottom: none; }
      .line-desc { font-size: 14px; font-weight: 600; }
      .line-date { font-size: 12px; color: #666; margin-top: 2px; }
      .line-total { font-weight: 700; white-space: nowrap; }
      .footer { flex-direction: column; }
      .grand { width: 100%; }
      .grand .label, .grand .value { flex: 1; text-align: center; }
      .thanks { margin-top: 32px; font-size: 22px; }
    }
  </style>
</head>
<body>
  <div class="brand">
    ${logoImg(logoDataUrl(logos.apex), "Apex Detailing", "apex", 84, 98)}
    <div>
      <div class="name">Apex Detailing</div>
      <div class="tag">Invoice</div>
    </div>
    <div class="certs">
      ${logoImg(logoDataUrl(logos.cerakote), "Cerakote", "cerakote", 126, 64)}
      ${logoImg(logoDataUrl(logos.proTeam), "Cerakote Pro Team", "proteam", 100, 64)}
    </div>
  </div>
  <div class="top">
    <div>${from}</div>
    <div class="meta">
      <div class="date">${escapeHtml(doc.invoiceDate)}</div>
      <div class="no">INVOICE NO. ${doc.invoiceNo}</div>
    </div>
  </div>
  ${clientName ? `<p class="client">CLIENT<br/>${escapeHtml(clientName)}</p>` : ""}
  <p><strong>BILL TO</strong><br/>${billTo}</p>
  <h2>PROJECT DETAILS</h2>
  <div class="table-wrap">
  <table>
    <thead>
      <tr><th></th><th>DESCRIPTION OF WORK</th><th class="num">Hours</th><th class="num">RATE</th><th class="num">TOTAL</th></tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>
  </div>
  <div class="lines-mobile">${mobileLines}</div>
  <div class="footer">
    <div class="account">${doc.accountInfo ? `Account information: ${escapeHtml(doc.accountInfo)}` : ""}</div>
    <div class="grand"><div class="label">TOTAL</div><div class="value">${money(doc.grandTotalCents)}</div></div>
  </div>
  <div class="thanks">THANK YOU</div>
</body>
</html>`;
}

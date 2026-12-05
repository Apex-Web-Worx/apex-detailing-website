/**
 * hawerz → Google Sheets bridge
 *
 * One workbook holds every invoice. Each push creates (or replaces) a tab
 * named like "November 2026 Tony Robbins".
 *
 * Setup (once):
 * 1. Open your invoice Google Sheet.
 * 2. Extensions → Apps Script → paste this file → Save.
 * 3. Deploy → New deployment → Type: Web app
 *    - Execute as: Me
 *    - Who has access: Anyone (the hawerz server posts; only you have the URL)
 * 4. Copy the Web app URL into hawerz Settings → Invoice → Google Sheets webhook.
 */

function doPost(e) {
  try {
    var data = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    var result = writeInvoiceTab_(data);
    return ContentService.createTextOutput(
      JSON.stringify(result),
    ).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({
        ok: false,
        error: String(err && err.message ? err.message : err),
      }),
    ).setMimeType(ContentService.MimeType.JSON);
  }
}

function doGet() {
  return ContentService.createTextOutput(
    JSON.stringify({ ok: true, service: "hawerz-invoice-sheets" }),
  ).setMimeType(ContentService.MimeType.JSON);
}

function writeInvoiceTab_(data) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var tabName = String(data.tabName || "Invoice").slice(0, 90);
  var existing = ss.getSheetByName(tabName);
  if (existing) ss.deleteSheet(existing);
  var sheet = ss.insertSheet(tabName);

  var phone = String(data.phone || "");
  var taxId = String(data.taxId || "");
  var invoiceNo = Number(data.invoiceNo) || 1;
  var billTo = Array.isArray(data.billTo) ? data.billTo : [];
  var lines = Array.isArray(data.lines) ? data.lines : [];
  var accountInfo = String(data.accountInfo || "");
  var grandTotal = Number(data.grandTotal) || 0;

  sheet.getRange("A1").setValue(phone);
  sheet.getRange("A2").setValue(taxId ? "Federal Tax ID - " + taxId : "");
  sheet.getRange("E1").setValue("INVOICE NO. " + invoiceNo).setFontWeight("bold");

  sheet.getRange("A4").setValue("BILL TO").setFontWeight("bold");
  for (var i = 0; i < billTo.length; i++) {
    sheet.getRange(5 + i, 1).setValue(String(billTo[i]));
  }

  var headerRow = 5 + Math.max(billTo.length, 1) + 2;
  sheet.getRange(headerRow, 1).setValue("PROJECT DETAILS").setFontWeight("bold");
  headerRow += 1;

  sheet
    .getRange(headerRow, 1, 1, 5)
    .setValues([["", "DESCRIPTION OF WORK", "Hours", "RATE", "TOTAL"]])
    .setFontWeight("bold");
  sheet.getRange(headerRow, 3, 1, 3).setHorizontalAlignment("right");

  var money = function (n) {
    if (n === null || n === undefined || n === "") return "";
    return Number(n);
  };

  var start = headerRow + 1;
  for (var r = 0; r < lines.length; r++) {
    var line = lines[r] || {};
    var rate =
      line.kind === "expense" || line.rate === null || line.rate === undefined
        ? ""
        : money(line.rate);
    sheet.getRange(start + r, 1, 1, 5).setValues([
      [
        String(line.dateLabel || ""),
        String(line.description || ""),
        String(line.hoursLabel || ""),
        rate,
        money(line.total),
      ],
    ]);
  }

  var end = start + Math.max(lines.length, 1) - 1;
  if (lines.length > 0) {
    sheet.getRange(start, 4, lines.length, 2).setNumberFormat("$#,##0.00");
    sheet
      .getRange(start, 5, lines.length, 1)
      .setBackground("#c5d39a")
      .setFontWeight("bold");
    sheet.getRange(start, 3, lines.length, 3).setHorizontalAlignment("right");
  }

  var totalRow = end + 2;
  sheet.getRange(totalRow, 4).setValue("TOTAL").setFontWeight("bold");
  sheet
    .getRange(totalRow, 5)
    .setValue(grandTotal)
    .setNumberFormat("$#,##0.00")
    .setBackground("#7f9e45")
    .setFontWeight("bold");

  if (accountInfo) {
    sheet.getRange(totalRow + 1, 1).setValue("Account information: " + accountInfo);
  }
  sheet
    .getRange(totalRow + 4, 1, 1, 5)
    .merge()
    .setValue("THANK YOU")
    .setFontWeight("bold")
    .setFontSize(18)
    .setHorizontalAlignment("center");

  sheet.setColumnWidth(1, 110);
  sheet.setColumnWidth(2, 220);
  sheet.setColumnWidth(3, 70);
  sheet.setColumnWidth(4, 90);
  sheet.setColumnWidth(5, 100);

  var sheetUrl =
    "https://docs.google.com/spreadsheets/d/" +
    ss.getId() +
    "/edit#gid=" +
    sheet.getSheetId();

  return {
    ok: true,
    tabName: tabName,
    spreadsheetUrl: ss.getUrl(),
    sheetUrl: sheetUrl,
  };
}

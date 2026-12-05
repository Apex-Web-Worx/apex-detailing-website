/**
 * hawerz → Google Sheets bridge
 *
 * One workbook holds every invoice. Each push creates (or replaces) a tab
 * named like "November 2026 Tony Robbins", laid out like your template:
 * from-block, date + invoice no, BILL TO, PROJECT DETAILS, TOTAL, THANK YOU.
 *
 * Setup (once):
 * 1. Open your invoice Google Sheet.
 * 2. Extensions → Apps Script → paste this file → Save.
 * 3. Deploy → New deployment → Type: Web app
 *    - Execute as: Me
 *    - Who has access: Anyone (the hawerz server posts; only you have the URL)
 * 4. Copy the Web app URL into hawerz Settings → Invoice → Google Sheets webhook.
 * 5. Redeploy after pasting updates to this script.
 */

var COLOR_TOTAL_COL = "#d5dfb8";
var COLOR_TOTAL_LABEL = "#e6e2d8";
var COLOR_TOTAL_VALUE = "#8fad4f";
var COLOR_LINE = "#c9c9c9";
/** Letterhead mark size — matches approved sheet screenshot (fills col A). */
var LOGO_SIZE_PX = 120;
var LOGO_ROW_HEIGHT = 128;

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
    JSON.stringify({
      ok: true,
      service: "hawerz-invoice-sheets",
      version: 4,
      supportsLogo: true,
      logoSizePx: LOGO_SIZE_PX,
    }),
  ).setMimeType(ContentService.MimeType.JSON);
}

/**
 * Insert letterhead image at A1. Tries blob insert, then Drive-hosted insert.
 * Returns { ok, error?, via? }.
 */
function insertLetterheadLogo_(sheet, logoPngBase64) {
  var raw = String(logoPngBase64 || "").replace(/\s+/g, "");
  if (!raw) return { ok: false, error: "logo_missing" };
  var bytes = Utilities.base64Decode(raw);
  // JPEG FF D8 as signed bytes → -1, -40
  var isJpeg =
    bytes.length >= 2 &&
    ((bytes[0] === -1 && bytes[1] === -40) ||
      (bytes[0] === 255 && bytes[1] === 216));
  var mime = isJpeg ? "image/jpeg" : "image/png";
  var fname = isJpeg ? "hawerz-logo.jpg" : "hawerz-logo.png";
  var blob = Utilities.newBlob(bytes, mime, fname);
  sheet.setRowHeight(1, LOGO_ROW_HEIGHT);

  try {
    sheet
      .insertImage(blob, 1, 1)
      .setWidth(LOGO_SIZE_PX)
      .setHeight(LOGO_SIZE_PX);
    return { ok: true, via: "blob" };
  } catch (directErr) {
    // Fall back: host briefly on Drive (more reliable in some web-app deploys).
    var file = null;
    try {
      file = DriveApp.createFile(blob);
      file.setSharing(
        DriveApp.Access.ANYONE_WITH_LINK,
        DriveApp.Permission.VIEW,
      );
      var img = sheet.insertImage(file.getDownloadUrl(), 1, 1);
      img.setWidth(LOGO_SIZE_PX).setHeight(LOGO_SIZE_PX);
      return { ok: true, via: "drive" };
    } catch (driveErr) {
      return {
        ok: false,
        error:
          String(directErr && directErr.message ? directErr.message : directErr) +
          " | " +
          String(driveErr && driveErr.message ? driveErr.message : driveErr),
      };
    } finally {
      if (file) {
        try {
          file.setTrashed(true);
        } catch (trashErr) {
          // ignore
        }
      }
    }
  }
}

function writeInvoiceTab_(data) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var tabName = String(data.tabName || "Invoice").slice(0, 90);
  var existing = ss.getSheetByName(tabName);
  if (existing) ss.deleteSheet(existing);
  var sheet = ss.insertSheet(tabName);

  var fromName = String(data.fromName || "");
  var fromAddress = Array.isArray(data.fromAddress) ? data.fromAddress : [];
  var phone = String(data.phone || "");
  var taxId = String(data.taxId || "");
  var invoiceNo = Number(data.invoiceNo) || 1;
  var invoiceDate = String(data.invoiceDate || "");
  var billTo = Array.isArray(data.billTo) ? data.billTo : [];
  var lines = Array.isArray(data.lines) ? data.lines : [];
  var accountInfo = String(data.accountInfo || "");
  var grandTotal = Number(data.grandTotal) || 0;
  var logoPngBase64 = String(data.logoPngBase64 || "").replace(/\s+/g, "");

  sheet.setHiddenGridlines(true);
  // Wide enough for address; logo itself is LOGO_SIZE_PX (approved screenshot size).
  sheet.setColumnWidth(1, 280);
  sheet.setColumnWidth(2, 240);
  sheet.setColumnWidth(3, 72);
  sheet.setColumnWidth(4, 96);
  sheet.setColumnWidth(5, 108);

  // —— Header: Michail Gurov logo (optional) + from block (A) + date / invoice no ——
  var row = 1;
  var logoResult = { ok: false, error: "logo_not_requested" };
  var logoRequested = !!logoPngBase64;
  if (logoRequested) {
    logoResult = insertLetterheadLogo_(sheet, logoPngBase64);
    if (logoResult.ok) {
      row = 2;
      sheet.setRowHeight(2, 8);
      row = 3;
    } else {
      row = 1;
    }
  }
  var metaRowDate = logoResult.ok ? 2 : 2;
  var metaRowInv = logoResult.ok ? 4 : 4;
  if (fromName) {
    sheet.getRange(row, 1).setValue(fromName).setFontWeight("bold");
    row++;
  }
  for (var a = 0; a < fromAddress.length; a++) {
    sheet.getRange(row, 1).setValue(String(fromAddress[a]));
    row++;
  }
  if (phone) {
    sheet.getRange(row, 1).setValue(phone);
    row++;
  }
  if (taxId) {
    sheet.getRange(row, 1).setValue("Federal Tax ID - " + taxId);
    row++;
  }
  var fromEnd = Math.max(row - 1, 1);

  sheet
    .getRange(metaRowDate, 4, 1, 2)
    .merge()
    .setValue(invoiceDate)
    .setHorizontalAlignment("center");
  sheet
    .getRange(metaRowDate, 4, 1, 2)
    .setBorder(true, false, true, false, false, false, COLOR_LINE, SpreadsheetApp.BorderStyle.SOLID);
  sheet
    .getRange(metaRowInv, 4, 1, 2)
    .merge()
    .setValue("INVOICE NO. " + invoiceNo)
    .setFontWeight("bold")
    .setHorizontalAlignment("center");
  sheet
    .getRange(metaRowInv, 4, 1, 2)
    .setBorder(false, false, true, false, false, false, COLOR_LINE, SpreadsheetApp.BorderStyle.SOLID);

  row = Math.max(fromEnd + 2, 7);

  // —— BILL TO ——
  sheet.getRange(row, 1).setValue("BILL TO").setFontWeight("bold").setFontSize(11);
  row++;
  for (var b = 0; b < billTo.length; b++) {
    sheet.getRange(row, 1).setValue(String(billTo[b]));
    row++;
  }
  row += 2;

  // —— PROJECT DETAILS ——
  sheet.getRange(row, 1).setValue("PROJECT DETAILS").setFontWeight("bold").setFontSize(11);
  row++;
  var headerRow = row;
  sheet
    .getRange(headerRow, 1, 1, 5)
    .setValues([["", "DESCRIPTION OF WORK", "Hours", "RATE", "TOTAL"]])
    .setFontWeight("bold")
    .setHorizontalAlignment("center");
  sheet.getRange(headerRow, 1, 1, 5).setBorder(
    true,
    true,
    true,
    true,
    true,
    true,
    COLOR_LINE,
    SpreadsheetApp.BorderStyle.SOLID,
  );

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
    sheet
      .getRange(start, 1, lines.length, 5)
      .setBorder(true, true, true, true, true, true, COLOR_LINE, SpreadsheetApp.BorderStyle.SOLID);
    sheet.getRange(start, 4, lines.length, 2).setNumberFormat("$#,##0.00");
    sheet
      .getRange(start, 5, lines.length, 1)
      .setBackground(COLOR_TOTAL_COL)
      .setFontWeight("bold");
    sheet.getRange(start, 3, lines.length, 3).setHorizontalAlignment("right");
  }

  var totalRow = end + 2;
  sheet
    .getRange(totalRow, 4)
    .setValue("TOTAL")
    .setFontWeight("bold")
    .setBackground(COLOR_TOTAL_LABEL)
    .setHorizontalAlignment("center")
    .setBorder(true, true, true, true, false, false, COLOR_LINE, SpreadsheetApp.BorderStyle.SOLID);
  sheet
    .getRange(totalRow, 5)
    .setValue(grandTotal)
    .setNumberFormat("$#,##0.00")
    .setBackground(COLOR_TOTAL_VALUE)
    .setFontWeight("bold")
    .setHorizontalAlignment("right")
    .setBorder(true, true, true, true, false, false, COLOR_LINE, SpreadsheetApp.BorderStyle.SOLID);

  if (accountInfo) {
    sheet
      .getRange(totalRow, 1, 1, 3)
      .merge()
      .setValue("Account information: " + accountInfo)
      .setWrap(true)
      .setVerticalAlignment("middle");
  }

  sheet
    .getRange(totalRow + 4, 1, 1, 5)
    .merge()
    .setValue("THANK YOU")
    .setFontWeight("bold")
    .setFontSize(22)
    .setHorizontalAlignment("center");

  sheet.getRange(1, 1, Math.max(fromEnd, 1), 1).setFontSize(11);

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
    logoRequested: logoRequested,
    logoInserted: !!(logoResult && logoResult.ok),
    logoVia: logoResult && logoResult.via ? logoResult.via : null,
    logoError:
      logoRequested && logoResult && !logoResult.ok
        ? String(logoResult.error || "logo_insert_failed")
        : null,
    scriptVersion: 4,
    logoSizePx: LOGO_SIZE_PX,
  };
}

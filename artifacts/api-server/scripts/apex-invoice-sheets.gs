/**
 * Apex Detailing → Google Sheets bridge
 *
 * One workbook holds invoices for this Sheet. Each push creates (or replaces)
 * a tab named like "January 2027 Jane Doe #12". A delete action removes that
 * tab. Recurring clients can each have their own workbook and webhook.
 *
 * Setup (once):
 * 1. Open your invoice Google Sheet.
 * 2. Extensions → Apps Script → paste this file → Save.
 * 3. Deploy → New deployment → Type: Web app
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 4. Copy the Web app URL (must end in /exec) into Admin → Invoices.
 * 5. Redeploy after pasting updates to this script.
 */

var COLOR_TOTAL_COL = "#d5dfb8";
var COLOR_TOTAL_LABEL = "#e6e2d8";
var COLOR_TOTAL_VALUE = "#8fad4f";
var COLOR_LINE = "#c9c9c9";
var LOGO_SIZE_PX = 120;
var LOGO_ROW_HEIGHT = 128;

function doPost(e) {
  try {
    var data = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    var result = data && data.action === "delete" ? deleteInvoiceTab_(data) : writeInvoiceTab_(data);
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
      service: "apex-invoice-sheets",
      version: 6,
      supportsLogo: true,
      supportsCertLogos: true,
      supportsDelete: true,
      logoSizePx: LOGO_SIZE_PX,
    }),
  ).setMimeType(ContentService.MimeType.JSON);
}

function decodeLogoBlob_(logoPngBase64, filename) {
  var raw = String(logoPngBase64 || "").replace(/\s+/g, "");
  if (!raw) return null;
  var bytes = Utilities.base64Decode(raw);
  var isJpeg =
    bytes.length >= 2 &&
    ((bytes[0] === -1 && bytes[1] === -40) ||
      (bytes[0] === 255 && bytes[1] === 216));
  var mime = isJpeg ? "image/jpeg" : "image/png";
  var name = isJpeg ? filename.replace(/\.png$/, ".jpg") : filename;
  return Utilities.newBlob(bytes, mime, name);
}

function insertSheetImage_(sheet, blob, col, row, widthPx, heightPx) {
  try {
    sheet
      .insertImage(blob, col, row)
      .setWidth(widthPx)
      .setHeight(heightPx);
    return { ok: true, via: "blob" };
  } catch (directErr) {
    var file = null;
    try {
      file = DriveApp.createFile(blob);
      file.setSharing(
        DriveApp.Access.ANYONE_WITH_LINK,
        DriveApp.Permission.VIEW,
      );
      var img = sheet.insertImage(file.getDownloadUrl(), col, row);
      img.setWidth(widthPx).setHeight(heightPx);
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

function insertLetterheadLogos_(sheet, data) {
  var apex = decodeLogoBlob_(data.logoPngBase64, "apex-logo.png");
  var cerakote = decodeLogoBlob_(data.cerakoteLogoBase64, "cerakote-logo.png");
  var proTeam = decodeLogoBlob_(data.proTeamLogoBase64, "proteam-logo.png");
  if (!apex && !cerakote && !proTeam) {
    return { ok: false, error: "logo_missing", inserted: 0 };
  }
  sheet.setRowHeight(1, LOGO_ROW_HEIGHT);
  var inserted = 0;
  var errors = [];
  if (apex) {
    var a = insertSheetImage_(sheet, apex, 1, 1, LOGO_SIZE_PX, LOGO_SIZE_PX);
    if (a.ok) inserted++;
    else errors.push("apex: " + a.error);
  }
  if (cerakote) {
    var c = insertSheetImage_(sheet, cerakote, 3, 1, 150, 76);
    if (c.ok) inserted++;
    else errors.push("cerakote: " + c.error);
  }
  if (proTeam) {
    var p = insertSheetImage_(sheet, proTeam, 5, 1, 110, 70);
    if (p.ok) inserted++;
    else errors.push("proteam: " + p.error);
  }
  return {
    ok: inserted > 0,
    inserted: inserted,
    error: errors.length ? errors.join(" | ") : null,
  };
}

function deleteInvoiceTab_(data) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var tabName = String(data.tabName || "").slice(0, 90);
  if (!tabName) {
    return { ok: false, error: "tab_name_missing" };
  }
  var sheet = ss.getSheetByName(tabName);
  if (!sheet) {
    return { ok: true, deleted: false, missing: true, tabName: tabName, scriptVersion: 6 };
  }
  if (ss.getSheets().length === 1) {
    sheet.clear();
    sheet.getRange(1, 1).setValue("Deleted invoice tab");
    return { ok: true, deleted: false, cleared: true, tabName: tabName, scriptVersion: 6 };
  }
  ss.deleteSheet(sheet);
  return { ok: true, deleted: true, tabName: tabName, scriptVersion: 6 };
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
  var clientLabel = String(data.clientLabel || "");
  var billTo = Array.isArray(data.billTo) ? data.billTo : [];
  var lines = Array.isArray(data.lines) ? data.lines : [];
  var accountInfo = String(data.accountInfo || "");
  var grandTotal = Number(data.grandTotal) || 0;
  if (!clientLabel && billTo.length) clientLabel = String(billTo[0] || "");

  sheet.setHiddenGridlines(true);
  sheet.setColumnWidth(1, 280);
  sheet.setColumnWidth(2, 240);
  sheet.setColumnWidth(3, 72);
  sheet.setColumnWidth(4, 96);
  sheet.setColumnWidth(5, 108);

  var row = 1;
  var logoResult = insertLetterheadLogos_(sheet, data);
  if (logoResult.ok) {
    row = 2;
    sheet.setRowHeight(2, 8);
    row = 3;
  }
  var metaRowDate = 2;
  var metaRowInv = 4;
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

  if (clientLabel) {
    sheet.getRange(row, 1).setValue("CLIENT").setFontWeight("bold").setFontSize(11);
    row++;
    sheet.getRange(row, 1).setValue(clientLabel).setFontWeight("bold");
    row += 2;
  }

  sheet.getRange(row, 1).setValue("BILL TO").setFontWeight("bold").setFontSize(11);
  row++;
  for (var b = 0; b < billTo.length; b++) {
    sheet.getRange(row, 1).setValue(String(billTo[b]));
    row++;
  }
  row += 2;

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
    logoRequested: true,
    logoInserted: !!(logoResult && logoResult.ok),
    logoError: logoResult && !logoResult.ok ? String(logoResult.error || "logo_insert_failed") : null,
    scriptVersion: 6,
    logoSizePx: LOGO_SIZE_PX,
  };
}

/**
 * hawerz → Google Sheets bridge
 *
 * One client webhook is one workbook. Tabs are month + client, for example
 * "January 2026 Acolad" or "February 2026 Tony Robbins". Events are not given
 * their own tabs.
 *
 * First export for a month+client creates that tab with the letterhead layout.
 * A later export of a different event in the same month and client APPENDS
 * that event's heading and lines. Earlier events stay. Re-exporting the same
 * event.id updates that event's block and does not duplicate it.
 * The tab TOTAL is the sum of every event currently on the tab.
 *
 * Do not delete the tab on update. Version 4 and older replaced the whole tab.
 *
 * Setup (once):
 * 1. Open the client's invoice Google Sheet (Acolad workbook, or Tony Robbins).
 * 2. Extensions → Apps Script → paste this file → Save.
 * 3. Deploy → New deployment → Type: Web app
 *    - Execute as: Me
 *    - Who has access: Anyone (the hawerz server posts; only you have the URL)
 * 4. Copy the Web app URL into hawerz Settings → that client's Google Sheets webhook.
 * 5. After pasting this version (scriptVersion 5), you MUST redeploy:
 *    Deploy → Manage deployments → Edit → New version.
 *    Until then the live script still replaces the month tab.
 */

var SCRIPT_VERSION = 5;
var COLOR_TOTAL_COL = "#d5dfb8";
var COLOR_TOTAL_LABEL = "#e6e2d8";
var COLOR_TOTAL_VALUE = "#8fad4f";
var COLOR_LINE = "#c9c9c9";
var COLOR_EVENT_HEAD = "#e6e2d8";
/** Letterhead mark size — matches approved sheet screenshot (fills col A). */
var LOGO_SIZE_PX = 120;
var LOGO_ROW_HEIGHT = 128;
var EVENT_MARKER_PREFIX = "HAWERZ_EVENT:";
var LEGACY_EVENT_ID = "legacy";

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
      version: SCRIPT_VERSION,
      supportsLogo: true,
      supportsAppend: true,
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

function money_(n) {
  if (n === null || n === undefined || n === "") return "";
  return Number(n);
}

function lineFromPayload_(line) {
  line = line || {};
  var kind = String(line.kind || "work");
  var rate =
    kind === "expense" || line.rate === null || line.rate === undefined
      ? ""
      : money_(line.rate);
  return {
    dateLabel: String(line.dateLabel || ""),
    description: String(line.description || ""),
    hoursLabel: String(line.hoursLabel || ""),
    rate: rate,
    total: money_(line.total),
    kind: kind,
  };
}

function incomingEventBlock_(data) {
  var eventId = String(data.eventId || "").trim();
  if (!eventId) {
    throw new Error("eventId_required");
  }
  var lines = Array.isArray(data.lines) ? data.lines : [];
  var mapped = [];
  for (var i = 0; i < lines.length; i++) {
    mapped.push(lineFromPayload_(lines[i]));
  }
  return {
    eventId: eventId,
    eventName: String(data.eventName || data.projectTitle || "Event").trim() || "Event",
    lines: mapped,
  };
}

function findRowByValue_(sheet, value) {
  var last = Math.max(sheet.getLastRow(), 1);
  var col = sheet.getRange(1, 1, last, 1).getValues();
  for (var r = 0; r < col.length; r++) {
    if (String(col[r][0] || "") === value) return r + 1;
  }
  return 0;
}

/**
 * Read event blocks already on a month tab.
 * Column F stores HAWERZ_EVENT:<eventId> on the heading row.
 * Tabs written by scriptVersion 4 have no markers; those lines are kept as
 * an "Earlier export" block so a later append does not wipe them.
 */
function readEventBlocks_(sheet) {
  var projectRow = findRowByValue_(sheet, "PROJECT DETAILS");
  if (!projectRow) return [];
  var last = sheet.getLastRow();
  if (last < projectRow + 2) return [];
  var start = projectRow + 2;
  var width = Math.max(sheet.getLastColumn(), 6);
  var values = sheet.getRange(start, 1, last - start + 1, width).getValues();
  var blocks = [];
  var current = null;
  var sawMarker = false;
  var legacyLines = [];

  for (var i = 0; i < values.length; i++) {
    var row = values[i];
    var a = String(row[0] || "");
    var d = String(row[3] || "");
    if (a === "THANK YOU" || d === "TOTAL") break;
    var marker = String(row[5] || "");
    if (marker.indexOf(EVENT_MARKER_PREFIX) === 0) {
      sawMarker = true;
      if (current) blocks.push(current);
      current = {
        eventId: marker.slice(EVENT_MARKER_PREFIX.length),
        eventName: a || "Event",
        lines: [],
      };
      continue;
    }
    var total = row[4];
    var hasLine =
      a ||
      String(row[1] || "") ||
      String(row[2] || "") ||
      (total !== "" && total !== null);
    if (!hasLine) continue;
    var line = {
      dateLabel: a,
      description: String(row[1] || ""),
      hoursLabel: String(row[2] || ""),
      rate: row[3] === "" || row[3] === null ? "" : row[3],
      total: total === "" || total === null ? 0 : Number(total) || 0,
      kind: "work",
    };
    if (current) current.lines.push(line);
    else legacyLines.push(line);
  }
  if (current) blocks.push(current);
  if (!sawMarker && legacyLines.length > 0) {
    blocks.push({
      eventId: LEGACY_EVENT_ID,
      eventName: "Earlier export",
      lines: legacyLines,
    });
  }
  return blocks;
}

function mergeEventBlocks_(existing, incoming) {
  var mode = existing.length === 0 ? "created" : "appended";
  var next = [];
  var replaced = false;
  for (var i = 0; i < existing.length; i++) {
    if (existing[i].eventId === incoming.eventId) {
      next.push(incoming);
      replaced = true;
    } else {
      next.push(existing[i]);
    }
  }
  if (replaced) mode = "updated";
  else next.push(incoming);
  return { mode: mode, events: next };
}

function tabGrandTotal_(events) {
  var sum = 0;
  for (var i = 0; i < events.length; i++) {
    var lines = events[i].lines || [];
    for (var r = 0; r < lines.length; r++) {
      sum += Number(lines[r].total) || 0;
    }
  }
  return sum;
}

function applySheetChrome_(sheet) {
  sheet.setHiddenGridlines(true);
  sheet.setColumnWidth(1, 280);
  sheet.setColumnWidth(2, 240);
  sheet.setColumnWidth(3, 72);
  sheet.setColumnWidth(4, 96);
  sheet.setColumnWidth(5, 108);
  sheet.hideColumns(6);
}

function writeLetterhead_(sheet, data, logoPngBase64, insertLogo) {
  var fromName = String(data.fromName || "");
  var fromAddress = Array.isArray(data.fromAddress) ? data.fromAddress : [];
  var phone = String(data.phone || "");
  var taxId = String(data.taxId || "");
  var invoiceNo = Number(data.invoiceNo) || 1;
  var invoiceDate = String(data.invoiceDate || "");
  var billTo = Array.isArray(data.billTo) ? data.billTo : [];

  var row = 1;
  var logoResult = { ok: false, error: "logo_not_requested" };
  var logoRequested = !!logoPngBase64;
  var alreadyHasLogo = sheet.getImages && sheet.getImages().length > 0;
  if (logoRequested && insertLogo && !alreadyHasLogo) {
    logoResult = insertLetterheadLogo_(sheet, logoPngBase64);
    if (logoResult.ok) {
      row = 2;
      sheet.setRowHeight(2, 8);
      row = 3;
    } else {
      row = 1;
    }
  } else if (alreadyHasLogo || (logoRequested && !insertLogo)) {
    logoResult = { ok: alreadyHasLogo, via: alreadyHasLogo ? "existing" : null };
    if (alreadyHasLogo) {
      sheet.setRowHeight(1, LOGO_ROW_HEIGHT);
      row = 2;
      sheet.setRowHeight(2, 8);
      row = 3;
    }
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

  sheet.getRange(1, 1, Math.max(fromEnd, 1), 1).setFontSize(11);
  return {
    nextRow: headerRow + 1,
    fromEnd: fromEnd,
    logoRequested: logoRequested,
    logoResult: logoResult,
  };
}

function writeEventBlocks_(sheet, startRow, events) {
  var row = startRow;
  for (var e = 0; e < events.length; e++) {
    var block = events[e];
    sheet
      .getRange(row, 1, 1, 5)
      .merge()
      .setValue(String(block.eventName || "Event"))
      .setFontWeight("bold")
      .setBackground(COLOR_EVENT_HEAD);
    sheet
      .getRange(row, 6)
      .setValue(EVENT_MARKER_PREFIX + String(block.eventId || ""));
    row++;
    var lines = block.lines || [];
    if (lines.length > 0) {
      var values = [];
      for (var r = 0; r < lines.length; r++) {
        var line = lines[r] || {};
        values.push([
          String(line.dateLabel || ""),
          String(line.description || ""),
          String(line.hoursLabel || ""),
          line.rate === "" || line.rate === null || line.rate === undefined
            ? ""
            : money_(line.rate),
          money_(line.total),
        ]);
      }
      sheet.getRange(row, 1, values.length, 5).setValues(values);
      sheet
        .getRange(row, 1, values.length, 5)
        .setBorder(true, true, true, true, true, true, COLOR_LINE, SpreadsheetApp.BorderStyle.SOLID);
      sheet.getRange(row, 4, values.length, 2).setNumberFormat("$#,##0.00");
      sheet
        .getRange(row, 5, values.length, 1)
        .setBackground(COLOR_TOTAL_COL)
        .setFontWeight("bold");
      sheet.getRange(row, 3, values.length, 3).setHorizontalAlignment("right");
      row += values.length;
    }
    row += 1;
  }
  return row;
}

function writeFooter_(sheet, row, grandTotal, accountInfo) {
  var totalRow = row + 1;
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
}

function writeInvoiceTab_(data) {
  var lock = LockService.getDocumentLock();
  lock.waitLock(30000);
  try {
    return writeInvoiceTabLocked_(data);
  } finally {
    lock.releaseLock();
  }
}

function writeInvoiceTabLocked_(data) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var tabName = String(data.tabName || "Invoice").slice(0, 90);
  var incoming = incomingEventBlock_(data);
  var existing = ss.getSheetByName(tabName);
  var createdSheet = false;
  var sheet = existing;
  var priorEvents = [];

  // Never deleteSheet — that wiped earlier events in the same month.
  if (!sheet) {
    sheet = ss.insertSheet(tabName);
    createdSheet = true;
  } else {
    priorEvents = readEventBlocks_(sheet);
  }

  var merged = mergeEventBlocks_(createdSheet ? [] : priorEvents, incoming);
  if (createdSheet || priorEvents.length === 0) merged.mode = "created";

  var logoPngBase64 = String(data.logoPngBase64 || "").replace(/\s+/g, "");

  sheet.clear();
  applySheetChrome_(sheet);
  var hasLogoNow = sheet.getImages && sheet.getImages().length > 0;

  var header = writeLetterhead_(sheet, data, logoPngBase64, !hasLogoNow);
  var afterEvents = writeEventBlocks_(sheet, header.nextRow, merged.events);
  var tabTotal = tabGrandTotal_(merged.events);
  writeFooter_(sheet, afterEvents, tabTotal, String(data.accountInfo || ""));

  var sheetUrl =
    "https://docs.google.com/spreadsheets/d/" +
    ss.getId() +
    "/edit#gid=" +
    sheet.getSheetId();

  var logoResult = header.logoResult || {};
  return {
    ok: true,
    mode: merged.mode,
    tabName: tabName,
    eventId: incoming.eventId,
    eventName: incoming.eventName,
    eventCount: merged.events.length,
    tabGrandTotal: tabTotal,
    spreadsheetUrl: ss.getUrl(),
    sheetUrl: sheetUrl,
    logoRequested: header.logoRequested,
    logoInserted: !!(logoResult && logoResult.ok),
    logoVia: logoResult && logoResult.via ? logoResult.via : null,
    logoError:
      header.logoRequested && logoResult && !logoResult.ok
        ? String(logoResult.error || "logo_insert_failed")
        : null,
    scriptVersion: SCRIPT_VERSION,
    supportsAppend: true,
    logoSizePx: LOGO_SIZE_PX,
  };
}

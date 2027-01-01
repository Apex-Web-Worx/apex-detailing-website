import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import {
  db,
  invoiceClientsTable,
  invoiceDraftLinesTable,
  invoicesTable,
  invoiceSettingsTable,
  type InvoiceSnapshot,
} from "@workspace/db";
import { asc, desc, eq } from "drizzle-orm";
import { buildInvoiceXlsx } from "../lib/invoice-xlsx";
import {
  isAllowedSheetsWebhook,
  postSheetsWebhook,
  readSheetsResult,
  readSheetsScriptInfo,
} from "../lib/invoice-sheets";
import { loadStoredInvoiceLogos } from "../lib/invoice-logo";
import { formatInvoiceHtml, invoiceClientName } from "../lib/invoice-html";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const router: IRouter = Router();

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const expected = process.env["ADMIN_TOKEN"];
  if (!expected) {
    res.status(500).json({
      message: "Server is missing ADMIN_TOKEN. Set it in environment variables.",
    });
    return;
  }
  if (req.header("x-admin-token") !== expected) {
    res.status(401).json({ message: "Unauthorized" });
    return;
  }
  next();
}

function dollarsToCents(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw : Number(String(raw ?? "").replace(/[$,]/g, ""));
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}

function todayInvoiceDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}/${m}/${day}`;
}

/** Accept YYYY-MM-DD or YYYY/MM/DD and store YYYY/MM/DD. */
function normalizeInvoiceDate(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const m = /^(\d{4})[-/](\d{2})[-/](\d{2})$/.exec(raw.trim());
  if (!m) return null;
  return `${m[1]}/${m[2]}/${m[3]}`;
}

function formatLineDate(raw: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!m) return raw.trim().slice(0, 40);
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/** Unique tab per invoice so November and December (and repeats) never overwrite. */
function sheetTabName(clientLabel: string, invoiceDate: string, invoiceNo: number): string {
  const m = /^(\d{4})\/(\d{2})\/(\d{2})$/.exec(invoiceDate);
  const label = clientLabel.trim() || "Invoice";
  const suffix = ` #${invoiceNo}`;
  if (!m) return `${label}${suffix}`.slice(0, 90);
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
  const monthYear = d.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  return `${monthYear} ${label}${suffix}`.slice(0, 90);
}

async function loadSettings() {
  const [row] = await db
    .select()
    .from(invoiceSettingsTable)
    .where(eq(invoiceSettingsTable.id, 1));
  return (
    row ?? {
      id: 1,
      fromName: "Michail Gurov",
      fromAddress: "1114 E Lakota st, Nixa, MO 65714",
      phone: "(417) 527-6165",
      taxId: "84-4805066",
      accountInfo: "BANK AGCU 286582740 : 1900023943007, Michail Gurov",
      sheetsWebhook: "",
      nextNumber: 20,
      updatedAt: new Date(),
    }
  );
}

router.get("/admin/invoice-settings", requireAdmin, async (_req, res) => {
  const row = await loadSettings();
  res.json({
    fromName: row.fromName,
    fromAddress: row.fromAddress,
    phone: row.phone,
    taxId: row.taxId,
    accountInfo: row.accountInfo,
    sheetsWebhook: row.sheetsWebhook,
    nextNumber: row.nextNumber,
  });
});

router.patch("/admin/invoice-settings", requireAdmin, async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const patch: Partial<typeof invoiceSettingsTable.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (typeof body.fromName === "string") patch.fromName = body.fromName.trim().slice(0, 120);
  if (typeof body.fromAddress === "string") patch.fromAddress = body.fromAddress.trim().slice(0, 400);
  if (typeof body.phone === "string") patch.phone = body.phone.trim().slice(0, 40);
  if (typeof body.taxId === "string") patch.taxId = body.taxId.trim().slice(0, 40);
  if (typeof body.accountInfo === "string") patch.accountInfo = body.accountInfo.trim().slice(0, 300);
  if (typeof body.sheetsWebhook === "string") {
    const url = body.sheetsWebhook.trim();
    if (url && !isAllowedSheetsWebhook(url)) {
      res.status(400).json({ message: "Webhook must be a Google Apps Script URL." });
      return;
    }
    patch.sheetsWebhook = url;
  }
  const nextNumberRaw =
    typeof body.nextNumber === "number"
      ? body.nextNumber
      : typeof body.nextNumber === "string"
        ? Number(body.nextNumber)
        : NaN;
  if (Number.isFinite(nextNumberRaw) && nextNumberRaw >= 1) {
    patch.nextNumber = Math.floor(nextNumberRaw);
  }
  await db
    .insert(invoiceSettingsTable)
    .values({ id: 1, ...patch })
    .onConflictDoUpdate({
      target: invoiceSettingsTable.id,
      set: patch,
    });
  const row = await loadSettings();
  res.json(row);
});

router.get("/admin/invoice-clients", requireAdmin, async (_req, res) => {
  const clients = await db
    .select()
    .from(invoiceClientsTable)
    .orderBy(asc(invoiceClientsTable.label));
  res.json(clients);
});

router.post("/admin/invoice-clients", requireAdmin, async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const label = typeof body.label === "string" ? body.label.trim().slice(0, 120) : "";
  if (!label) {
    res.status(400).json({ message: "Client needs a name." });
    return;
  }
  const webhookError = clientWebhookError(body.sheetsWebhook);
  if (webhookError) {
    res.status(400).json({ message: webhookError });
    return;
  }
  const [created] = await db
    .insert(invoiceClientsTable)
    .values({
      label,
      billTo: typeof body.billTo === "string" ? body.billTo.trim().slice(0, 800) : label,
      phone: typeof body.phone === "string" ? body.phone.trim().slice(0, 40) : "",
      email: typeof body.email === "string" ? body.email.trim().slice(0, 160) : "",
      notes: typeof body.notes === "string" ? body.notes.trim().slice(0, 800) : "",
      sheetsWebhook: parseClientWebhook(body.sheetsWebhook),
      nextNumber: parseNextNumber(body.nextNumber, 20),
    })
    .returning();
  res.status(201).json(created);
});

router.get("/admin/invoice-clients/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    res.status(400).json({ message: "Invalid client id." });
    return;
  }
  const [client] = await db
    .select()
    .from(invoiceClientsTable)
    .where(eq(invoiceClientsTable.id, id));
  if (!client) {
    res.status(404).json({ message: "Client not found." });
    return;
  }
  const lines = await db
    .select()
    .from(invoiceDraftLinesTable)
    .where(eq(invoiceDraftLinesTable.clientId, id))
    .orderBy(asc(invoiceDraftLinesTable.sortOrder), asc(invoiceDraftLinesTable.id));
  const invoices = await db
    .select({
      id: invoicesTable.id,
      invoiceNo: invoicesTable.invoiceNo,
      invoiceDate: invoicesTable.invoiceDate,
      sheetTabName: invoicesTable.sheetTabName,
      sheetUrl: invoicesTable.sheetUrl,
      grandTotalCents: invoicesTable.grandTotalCents,
      filename: invoicesTable.filename,
      createdAt: invoicesTable.createdAt,
    })
    .from(invoicesTable)
    .where(eq(invoicesTable.clientId, id))
    .orderBy(desc(invoicesTable.createdAt));
  res.json({ client, lines, invoices });
});

router.patch("/admin/invoice-clients/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const [existing] = await db
    .select()
    .from(invoiceClientsTable)
    .where(eq(invoiceClientsTable.id, id));
  if (!existing) {
    res.status(404).json({ message: "Client not found." });
    return;
  }
  const webhookError = clientWebhookError(body.sheetsWebhook);
  if (webhookError) {
    res.status(400).json({ message: webhookError });
    return;
  }
  const nextLabel =
    typeof body.label === "string" && body.label.trim()
      ? body.label.trim().slice(0, 120)
      : existing.label;
  let nextBillTo =
    typeof body.billTo === "string" ? body.billTo.trim().slice(0, 800) : existing.billTo;
  const oldFirst = existing.billTo.split(/\r?\n/)[0]?.trim() || "";
  if (
    nextLabel !== existing.label &&
    (typeof body.billTo !== "string" || nextBillTo === existing.billTo) &&
    (oldFirst === existing.label || !nextBillTo)
  ) {
    const rest = nextBillTo.split(/\r?\n/).slice(1);
    nextBillTo = [nextLabel, ...rest].join("\n").trim();
  }
  const [updated] = await db
    .update(invoiceClientsTable)
    .set({
      label: nextLabel,
      billTo: nextBillTo,
      phone: typeof body.phone === "string" ? body.phone.trim().slice(0, 40) : existing.phone,
      email: typeof body.email === "string" ? body.email.trim().slice(0, 160) : existing.email,
      notes: typeof body.notes === "string" ? body.notes.trim().slice(0, 800) : existing.notes,
      sheetsWebhook:
        typeof body.sheetsWebhook === "string"
          ? parseClientWebhook(body.sheetsWebhook)
          : existing.sheetsWebhook,
      nextNumber:
        body.nextNumber == null
          ? existing.nextNumber
          : parseNextNumber(body.nextNumber, existing.nextNumber),
      updatedAt: new Date(),
    })
    .where(eq(invoiceClientsTable.id, id))
    .returning();
  res.json(updated);
});

router.delete("/admin/invoice-clients/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  await db.delete(invoiceClientsTable).where(eq(invoiceClientsTable.id, id));
  res.json({ ok: true });
});

router.post("/admin/invoice-clients/:id/lines", requireAdmin, async (req, res) => {
  const clientId = Number(req.params.id);
  const [client] = await db
    .select()
    .from(invoiceClientsTable)
    .where(eq(invoiceClientsTable.id, clientId));
  if (!client) {
    res.status(404).json({ message: "Client not found." });
    return;
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  const description =
    typeof body.description === "string" ? body.description.trim().slice(0, 240) : "";
  const rateCents = dollarsToCents(body.rate);
  if (!description || rateCents == null) {
    res.status(400).json({ message: "Add a description and a price." });
    return;
  }
  const existing = await db
    .select({ id: invoiceDraftLinesTable.id })
    .from(invoiceDraftLinesTable)
    .where(eq(invoiceDraftLinesTable.clientId, clientId));
  const [created] = await db
    .insert(invoiceDraftLinesTable)
    .values({
      clientId,
      dateLabel:
        typeof body.dateLabel === "string" ? formatLineDate(body.dateLabel) : "",
      description,
      hoursLabel:
        typeof body.hoursLabel === "string" ? body.hoursLabel.trim().slice(0, 40) : "",
      rateCents,
      sortOrder: existing.length,
    })
    .returning();
  res.status(201).json(created);
});

router.delete("/admin/invoice-clients/:id/lines/:lineId", requireAdmin, async (req, res) => {
  const lineId = Number(req.params.lineId);
  await db.delete(invoiceDraftLinesTable).where(eq(invoiceDraftLinesTable.id, lineId));
  res.json({ ok: true });
});

router.post("/admin/invoice-clients/:id/invoices", requireAdmin, async (req, res) => {
  const clientId = Number(req.params.id);
  const [client] = await db
    .select()
    .from(invoiceClientsTable)
    .where(eq(invoiceClientsTable.id, clientId));
  if (!client) {
    res.status(404).json({ message: "Client not found." });
    return;
  }
  const lines = await db
    .select()
    .from(invoiceDraftLinesTable)
    .where(eq(invoiceDraftLinesTable.clientId, clientId))
    .orderBy(asc(invoiceDraftLinesTable.sortOrder), asc(invoiceDraftLinesTable.id));
  if (lines.length === 0) {
    res.status(400).json({ message: "Add at least one charge line first." });
    return;
  }

  const settings = await loadSettings();
  let invoiceNo = Math.max(1, client.nextNumber || 20);
  const usedRows = await db
    .select({ invoiceNo: invoicesTable.invoiceNo })
    .from(invoicesTable)
    .where(eq(invoicesTable.clientId, clientId));
  const used = new Set(usedRows.map((row) => row.invoiceNo));
  while (used.has(invoiceNo)) invoiceNo += 1;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const invoiceDate = normalizeInvoiceDate(body.invoiceDate) || todayInvoiceDate();
  const tab = sheetTabName(client.label, invoiceDate, invoiceNo);
  const snapshot: InvoiceSnapshot = {
    fromName: settings.fromName,
    fromAddress: settings.fromAddress,
    phone: settings.phone,
    taxId: settings.taxId,
    accountInfo: settings.accountInfo,
    billTo: clientBillTo(client.label, client.billTo),
    clientLabel: client.label,
    invoiceNo,
    invoiceDate,
    sheetTabName: tab,
    lines: lines.map((l) => ({
      dateLabel: l.dateLabel,
      description: l.description,
      hoursLabel: l.hoursLabel,
      rateCents: l.rateCents,
      totalCents: l.rateCents,
    })),
    grandTotalCents: lines.reduce((n, l) => n + l.rateCents, 0),
  };

  const logos = await loadStoredInvoiceLogos();
  const xlsx = buildInvoiceXlsx(xlsxFromSnapshot(snapshot), logos);

  const filename = `apex-invoice-${client.id}-${invoiceNo}-${client.label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40)}.xlsx`;

  const [created] = await db
    .insert(invoicesTable)
    .values({
      clientId,
      invoiceNo,
      invoiceDate,
      sheetTabName: tab,
      grandTotalCents: snapshot.grandTotalCents,
      snapshot,
      filename,
      xlsx,
    })
    .returning();

  await db
    .delete(invoiceDraftLinesTable)
    .where(eq(invoiceDraftLinesTable.clientId, clientId));

  await db
    .update(invoiceClientsTable)
    .set({ nextNumber: invoiceNo + 1, updatedAt: new Date() })
    .where(eq(invoiceClientsTable.id, clientId));

  const sheet = await pushInvoiceToSheet(
    created.id,
    snapshot,
    client.sheetsWebhook.trim() || settings.sheetsWebhook,
  );

  res.status(201).json({
    id: created.id,
    invoiceNo,
    invoiceDate,
    sheetTabName: tab,
    sheetUrl: sheet.sheetUrl,
    sheetError: sheet.error,
    grandTotalCents: snapshot.grandTotalCents,
    filename,
  });
});

async function pushInvoiceToSheet(
  invoiceId: number,
  snapshot: InvoiceSnapshot,
  webhookRaw: string,
): Promise<{ sheetUrl: string | null; error: string | null }> {
  const webhook = webhookRaw.trim();
  if (!webhook) {
    return { sheetUrl: null, error: "Save the Google Sheets webhook first." };
  }
  if (!isAllowedSheetsWebhook(webhook)) {
    return { sheetUrl: null, error: "Webhook must be a Google Apps Script URL." };
  }
  try {
    const logos = await loadStoredInvoiceLogos();
    let supportsCertLogos = false;
    try {
      const info = await readSheetsScriptInfo(webhook);
      supportsCertLogos = info.supportsCertLogos || info.version >= 5;
    } catch (err) {
      console.error("[admin] sheets script version check failed:", err);
    }
    // Older deployed scripts only draw logoPngBase64. Send a combined letterhead
    // so Cerakote and Pro Team still appear until the new script is pasted.
    const sheetLogo = supportsCertLogos
      ? logos.apex
      : logos.letterhead?.length
        ? logos.letterhead
        : logos.apex;
    const payload = {
      tabName: snapshot.sheetTabName,
      fromName: snapshot.fromName,
      fromAddress: snapshot.fromAddress.split(/\r?\n/).filter(Boolean),
      phone: snapshot.phone,
      taxId: snapshot.taxId,
      clientLabel: invoiceClientName(snapshot),
      billTo: snapshot.billTo.split(/\r?\n/).filter(Boolean),
      invoiceNo: snapshot.invoiceNo,
      invoiceDate: snapshot.invoiceDate,
      projectTitle: "PROJECT DETAILS",
      accountInfo: snapshot.accountInfo,
      currency: "USD",
      grandTotal: snapshot.grandTotalCents / 100,
      logoPngBase64: sheetLogo?.toString("base64") || "",
      cerakoteLogoBase64: supportsCertLogos ? logos.cerakote?.toString("base64") || "" : "",
      proTeamLogoBase64: supportsCertLogos ? logos.proTeam?.toString("base64") || "" : "",
      lines: snapshot.lines.map((l) => ({
        dateLabel: l.dateLabel,
        description: l.description,
        hoursLabel: l.hoursLabel,
        rate: l.rateCents / 100,
        total: l.totalCents / 100,
        kind: "work",
      })),
    };
    const sheetRes = await postSheetsWebhook(webhook, payload);
    const result = await readSheetsResult(sheetRes);
    if (!result.ok) {
      console.error("[admin] sheets invoice push failed:", result.error);
      return { sheetUrl: null, error: result.error || "Google Sheet did not save the invoice." };
    }
    if (result.sheetUrl) {
      await db
        .update(invoicesTable)
        .set({ sheetUrl: result.sheetUrl, sheetWebhook: webhook })
        .where(eq(invoicesTable.id, invoiceId));
    } else {
      await db
        .update(invoicesTable)
        .set({ sheetWebhook: webhook })
        .where(eq(invoicesTable.id, invoiceId));
    }
    return { sheetUrl: result.sheetUrl || null, error: null };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not reach Google Sheets.";
    console.error("[admin] sheets invoice push failed:", err);
    return { sheetUrl: null, error: message };
  }
}

router.post("/admin/invoices/:id/sheet", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const [row] = await db.select().from(invoicesTable).where(eq(invoicesTable.id, id));
  if (!row) {
    res.status(404).json({ message: "Invoice not found." });
    return;
  }
  const settings = await loadSettings();
  const [client] = await db
    .select()
    .from(invoiceClientsTable)
    .where(eq(invoiceClientsTable.id, row.clientId));
  const sheet = await pushInvoiceToSheet(
    row.id,
    row.snapshot,
    row.sheetWebhook.trim() || client?.sheetsWebhook.trim() || settings.sheetsWebhook,
  );
  if (sheet.error) {
    res.status(502).json({ message: sheet.error, sheetUrl: sheet.sheetUrl });
    return;
  }
  res.json({ ok: true, sheetUrl: sheet.sheetUrl });
});

router.delete("/admin/invoices/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    res.status(400).json({ message: "Invalid invoice id." });
    return;
  }
  const [row] = await db.select().from(invoicesTable).where(eq(invoicesTable.id, id));
  if (!row) {
    res.status(404).json({ message: "Invoice not found." });
    return;
  }
  const settings = await loadSettings();
  const [client] = await db
    .select()
    .from(invoiceClientsTable)
    .where(eq(invoiceClientsTable.id, row.clientId));
  const webhook =
    row.sheetWebhook.trim() ||
    client?.sheetsWebhook.trim() ||
    settings.sheetsWebhook.trim();
  const sheet = await deleteInvoiceSheetTab(row.sheetTabName || row.snapshot.sheetTabName, webhook);
  await db.delete(invoicesTable).where(eq(invoicesTable.id, id));
  res.json({
    ok: true,
    invoiceNo: row.invoiceNo,
    sheetDeleted: sheet.deleted,
    sheetError: sheet.error,
  });
});

router.get("/admin/invoice-script", requireAdmin, async (_req, res) => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, "../../scripts/apex-invoice-sheets.gs"),
    path.resolve(here, "../scripts/apex-invoice-sheets.gs"),
    path.resolve(here, "../../../api-server/scripts/apex-invoice-sheets.gs"),
    path.resolve(process.cwd(), "artifacts/api-server/scripts/apex-invoice-sheets.gs"),
    path.resolve(process.cwd(), "scripts/apex-invoice-sheets.gs"),
    path.resolve(here, "../../../my-hawerz/scripts/hawerz-invoice-sheets.gs"),
    path.resolve(process.cwd(), "artifacts/my-hawerz/scripts/hawerz-invoice-sheets.gs"),
    path.resolve(process.cwd(), "../my-hawerz/scripts/hawerz-invoice-sheets.gs"),
  ];
  for (const file of candidates) {
    try {
      const text = readFileSync(file, "utf8");
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        'attachment; filename="apex-invoice-sheets.gs"',
      );
      res.send(text);
      return;
    } catch {
      // try next
    }
  }
  res.status(404).json({ message: "Invoice script file is missing." });
});

router.get("/admin/invoices/:id/preview", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const [row] = await db.select().from(invoicesTable).where(eq(invoicesTable.id, id));
  if (!row) {
    res.status(404).json({ message: "Invoice not found." });
    return;
  }
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(formatInvoiceHtml(row.snapshot, await loadStoredInvoiceLogos()));
});

router.get("/admin/invoices/:id/xlsx", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const [row] = await db.select().from(invoicesTable).where(eq(invoicesTable.id, id));
  if (!row) {
    res.status(404).json({ message: "Invoice not found." });
    return;
  }
  res.setHeader(
    "Content-Type",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
  res.setHeader("Content-Disposition", `attachment; filename="${row.filename}"`);
  // Rebuild so older invoices pick up client name and certification logos.
  const rebuilt = buildInvoiceXlsx(xlsxFromSnapshot(row.snapshot), await loadStoredInvoiceLogos());
  res.send(rebuilt);
});

function clientWebhookError(raw: unknown): string | null {
  if (raw == null || raw === "") return null;
  if (typeof raw !== "string") return "Webhook must be a Google Apps Script URL.";
  const url = raw.trim();
  if (!url) return null;
  if (!isAllowedSheetsWebhook(url)) return "Webhook must be a Google Apps Script URL.";
  return null;
}

function parseClientWebhook(raw: unknown): string {
  return typeof raw === "string" ? raw.trim() : "";
}

function parseNextNumber(raw: unknown, fallback: number): number {
  const value = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  if (!Number.isFinite(value) || value < 1) return fallback;
  return Math.floor(value);
}

async function deleteInvoiceSheetTab(
  tabName: string,
  webhookRaw: string,
): Promise<{ deleted: boolean; error: string | null }> {
  const webhook = webhookRaw.trim();
  const tab = tabName.trim();
  if (!tab || !webhook) return { deleted: false, error: null };
  if (!isAllowedSheetsWebhook(webhook)) {
    return { deleted: false, error: "Webhook must be a Google Apps Script URL." };
  }
  try {
    const info = await readSheetsScriptInfo(webhook);
    if (!info.supportsDelete && info.version < 6) {
      return {
        deleted: false,
        error:
          "Invoice deleted in admin. The Google Sheet tab is still there because the Sheet script is older. Paste the latest script, deploy a new version, then delete leftover tabs by hand.",
      };
    }
    const sheetRes = await postSheetsWebhook(webhook, { action: "delete", tabName: tab });
    const result = await readSheetsResult(sheetRes);
    if (!result.ok) {
      return { deleted: false, error: result.error || "Google Sheet tab was not deleted." };
    }
    return { deleted: true, error: null };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not reach Google Sheets.";
    return { deleted: false, error: message };
  }
}

function clientBillTo(label: string, billTo: string): string {
  const name = label.trim();
  const block = billTo.trim();
  if (!block) return name;
  if (block.toLowerCase().startsWith(name.toLowerCase())) return block;
  return `${name}\n${block}`;
}

function xlsxFromSnapshot(snapshot: InvoiceSnapshot) {
  return {
    fromName: snapshot.fromName,
    fromAddress: snapshot.fromAddress,
    phone: snapshot.phone,
    taxId: snapshot.taxId,
    accountInfo: snapshot.accountInfo,
    billTo: snapshot.billTo,
    invoiceNo: snapshot.invoiceNo,
    invoiceDate: snapshot.invoiceDate,
    clientLabel: invoiceClientName(snapshot),
    lines: snapshot.lines.map((l) => ({
      dateLabel: l.dateLabel,
      description: l.description,
      hoursLabel: l.hoursLabel,
      rate: l.rateCents / 100,
      total: l.totalCents / 100,
    })),
    grandTotal: snapshot.grandTotalCents / 100,
  };
}

export default router;

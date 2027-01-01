import {
  customType,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  index,
  uniqueIndex,
  jsonb,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});

/** Billing clients for Apex invoices (hawerz-style client directory). */
export const invoiceClientsTable = pgTable("invoice_clients", {
  id: serial("id").primaryKey(),
  label: text("label").notNull(),
  billTo: text("bill_to").notNull().default(""),
  phone: text("phone").notNull().default(""),
  email: text("email").notNull().default(""),
  notes: text("notes").notNull().default(""),
  sheetsWebhook: text("sheets_webhook").notNull().default(""),
  nextNumber: integer("next_number").notNull().default(20),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Uninvoiced charge lines sitting on a client until Create invoice. */
export const invoiceDraftLinesTable = pgTable(
  "invoice_draft_lines",
  {
    id: serial("id").primaryKey(),
    clientId: integer("client_id")
      .notNull()
      .references(() => invoiceClientsTable.id, { onDelete: "cascade" }),
    dateLabel: text("date_label").notNull().default(""),
    description: text("description").notNull(),
    hoursLabel: text("hours_label").notNull().default(""),
    rateCents: integer("rate_cents").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("invoice_draft_lines_client_id_idx").on(table.clientId)],
);

export type InvoiceSnapshot = {
  fromName: string;
  fromAddress: string;
  phone: string;
  taxId: string;
  accountInfo: string;
  billTo: string;
  clientLabel: string;
  invoiceNo: number;
  invoiceDate: string;
  sheetTabName: string;
  lines: Array<{
    dateLabel: string;
    description: string;
    hoursLabel: string;
    rateCents: number;
    totalCents: number;
  }>;
  grandTotalCents: number;
};

/** Finalized invoice + stored Excel file for one client. */
export const invoicesTable = pgTable(
  "invoices",
  {
    id: serial("id").primaryKey(),
    clientId: integer("client_id")
      .notNull()
      .references(() => invoiceClientsTable.id, { onDelete: "cascade" }),
    invoiceNo: integer("invoice_no").notNull(),
    invoiceDate: text("invoice_date").notNull(),
    sheetTabName: text("sheet_tab_name").notNull().default(""),
    sheetUrl: text("sheet_url"),
    sheetWebhook: text("sheet_webhook").notNull().default(""),
    grandTotalCents: integer("grand_total_cents").notNull(),
    snapshot: jsonb("snapshot").$type<InvoiceSnapshot>().notNull(),
    filename: text("filename").notNull(),
    xlsx: bytea("xlsx").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("invoices_client_id_idx").on(table.clientId),
    uniqueIndex("invoices_client_invoice_no_uidx").on(table.clientId, table.invoiceNo),
  ],
);

/** Website-owned invoice logos (Apex, Cerakote, Pro Team). */
export const siteAssetsTable = pgTable("site_assets", {
  key: text("key").primaryKey(),
  mime: text("mime").notNull().default("image/png"),
  data: bytea("data").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Shop invoice letterhead + Google Sheets webhook (single row). */
export const invoiceSettingsTable = pgTable("invoice_settings", {
  id: integer("id").primaryKey().default(1),
  fromName: text("from_name").notNull().default("Michail Gurov"),
  fromAddress: text("from_address").notNull().default("1114 E Lakota st, Nixa, MO 65714"),
  phone: text("phone").notNull().default("(417) 527-6165"),
  taxId: text("tax_id").notNull().default("84-4805066"),
  accountInfo: text("account_info")
    .notNull()
    .default("BANK AGCU 286582740 : 1900023943007, Michail Gurov"),
  sheetsWebhook: text("sheets_webhook").notNull().default(""),
  nextNumber: integer("next_number").notNull().default(20),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

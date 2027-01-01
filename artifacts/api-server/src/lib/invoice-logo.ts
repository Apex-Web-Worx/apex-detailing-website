import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pool } from "@workspace/db";
import type { InvoiceXlsxLogos } from "./invoice-xlsx";

const here = path.dirname(fileURLToPath(import.meta.url));

export const INVOICE_LOGO_KEYS = {
  apex: "invoice-logo-apex",
  cerakote: "invoice-logo-cerakote",
  proTeam: "invoice-logo-proteam",
  letterhead: "invoice-logo-letterhead",
} as const;

export type StoredInvoiceLogos = InvoiceXlsxLogos & {
  letterhead?: Buffer;
};

function readFirst(relPaths: string[]): Buffer | null {
  const roots = [
    path.resolve(here, "../../../apex-detailing/public/images"),
    path.resolve(here, "../../apex-detailing/public/images"),
    path.resolve(process.cwd(), "artifacts/apex-detailing/public/images"),
    path.resolve(process.cwd(), "../apex-detailing/public/images"),
  ];
  for (const root of roots) {
    for (const rel of relPaths) {
      try {
        return readFileSync(path.join(root, rel));
      } catch {
        // try next
      }
    }
  }
  return null;
}

function readLogoFiles(): StoredInvoiceLogos {
  return {
    apex: readFirst(["logo-nav.png"]) ?? undefined,
    cerakote:
      readFirst([
        "cerakote/cerakote-wordmark-invoice.png",
        "cerakote/cerakote-wordmark-orange.png",
      ]) ?? undefined,
    proTeam: readFirst(["cerakote/cerakote-proteam-badge.png"]) ?? undefined,
    letterhead: readFirst(["cerakote/invoice-letterhead.png"]) ?? undefined,
  };
}

async function upsertAsset(key: string, data: Buffer) {
  await pool.query(
    `INSERT INTO site_assets (key, mime, data, updated_at)
     VALUES ($1, 'image/png', $2, now())
     ON CONFLICT (key) DO UPDATE SET data = EXCLUDED.data, mime = EXCLUDED.mime, updated_at = now()`,
    [key, data],
  );
}

async function readAsset(key: string): Promise<Buffer | undefined> {
  const result = await pool.query<{ data: Buffer }>(
    `SELECT data FROM site_assets WHERE key = $1`,
    [key],
  );
  const data = result.rows[0]?.data;
  return data && data.length ? data : undefined;
}

/** Copy website logo files into the site database on boot. */
export async function ensureInvoiceLogosInDb(): Promise<void> {
  const files = readLogoFiles();
  if (files.apex?.length) await upsertAsset(INVOICE_LOGO_KEYS.apex, files.apex);
  if (files.cerakote?.length) await upsertAsset(INVOICE_LOGO_KEYS.cerakote, files.cerakote);
  if (files.proTeam?.length) await upsertAsset(INVOICE_LOGO_KEYS.proTeam, files.proTeam);
  if (files.letterhead?.length) await upsertAsset(INVOICE_LOGO_KEYS.letterhead, files.letterhead);
}

async function loadLogo(key: string, fallback?: Buffer): Promise<Buffer | undefined> {
  try {
    const stored = await readAsset(key);
    if (stored?.length) return stored;
  } catch {
    // table may not exist yet during first boot
  }
  return fallback?.length ? fallback : undefined;
}

/** Invoice logos from the website database, with file fallback. */
export async function loadStoredInvoiceLogos(): Promise<StoredInvoiceLogos> {
  await ensureInvoiceLogosInDb();
  const files = readLogoFiles();
  return {
    apex: await loadLogo(INVOICE_LOGO_KEYS.apex, files.apex),
    cerakote: await loadLogo(INVOICE_LOGO_KEYS.cerakote, files.cerakote),
    proTeam: await loadLogo(INVOICE_LOGO_KEYS.proTeam, files.proTeam),
    letterhead: await loadLogo(INVOICE_LOGO_KEYS.letterhead, files.letterhead),
  };
}

export function loadInvoiceLogoPng(): Buffer {
  const buf = readFirst(["logo-nav.png"]);
  if (!buf) throw new Error("Invoice logo file is missing (logo-nav.png)");
  return buf;
}

export function loadCerakoteLogoPng(): Buffer {
  const buf = readFirst([
    "cerakote/cerakote-wordmark-invoice.png",
    "cerakote/cerakote-wordmark-orange.png",
  ]);
  if (!buf) throw new Error("Cerakote logo file is missing");
  return buf;
}

export function loadProTeamLogoPng(): Buffer {
  const buf = readFirst(["cerakote/cerakote-proteam-badge.png"]);
  if (!buf) throw new Error("Pro Team logo file is missing");
  return buf;
}

export function invoiceLogoBase64(): string {
  return loadInvoiceLogoPng().toString("base64");
}

export function invoiceLogoDataUrl(): string {
  return `data:image/png;base64,${invoiceLogoBase64()}`;
}

export function cerakoteLogoDataUrl(): string {
  return `data:image/png;base64,${loadCerakoteLogoPng().toString("base64")}`;
}

export function proTeamLogoDataUrl(): string {
  return `data:image/png;base64,${loadProTeamLogoPng().toString("base64")}`;
}

export function logoDataUrl(buf?: Buffer): string {
  if (!buf?.length) return "";
  return `data:image/png;base64,${buf.toString("base64")}`;
}

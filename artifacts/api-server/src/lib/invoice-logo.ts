import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

/** Apex Detailing mark used on invoice Excel, preview, and Google Sheets. */
export function loadInvoiceLogoPng(): Buffer {
  const candidates = [
    path.resolve(here, "../../../apex-detailing/public/images/logo-nav.png"),
    path.resolve(here, "../../apex-detailing/public/images/logo-nav.png"),
    path.resolve(process.cwd(), "artifacts/apex-detailing/public/images/logo-nav.png"),
    path.resolve(process.cwd(), "../apex-detailing/public/images/logo-nav.png"),
  ];
  for (const file of candidates) {
    try {
      return readFileSync(file);
    } catch {
      // try next path
    }
  }
  throw new Error("Invoice logo file is missing (logo-nav.png)");
}

export function invoiceLogoBase64(): string {
  return loadInvoiceLogoPng().toString("base64");
}

export function invoiceLogoDataUrl(): string {
  return `data:image/png;base64,${invoiceLogoBase64()}`;
}

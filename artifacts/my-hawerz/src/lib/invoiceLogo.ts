import {
  MICHAIL_LOGO_ALT_DATA_URL,
  MICHAIL_LOGO_ALT_JPEG_BASE64,
} from "./michailLogoAltBase64";
import {
  MICHAIL_LOGO_DATA_URL,
  MICHAIL_LOGO_PNG_BASE64,
} from "./michailLogoBase64";

/** Invoice letterhead mark variants. */
export type InvoiceLogoStyle = "mark" | "classic";

export const DEFAULT_INVOICE_LOGO_STYLE: InvoiceLogoStyle = "classic";

export function normalizeInvoiceLogoStyle(
  value: unknown,
): InvoiceLogoStyle {
  return value === "mark" ? "mark" : "classic";
}

export function invoiceLogoAssets(style: InvoiceLogoStyle = "mark"): {
  dataUrl: string;
  /** Raw base64 for Sheets insertImage (PNG or JPEG bytes). */
  imageBase64: string;
  label: string;
} {
  if (style === "classic") {
    return {
      dataUrl: MICHAIL_LOGO_ALT_DATA_URL,
      imageBase64: MICHAIL_LOGO_ALT_JPEG_BASE64,
      label: "Abstract cream letterhead",
    };
  }
  return {
    dataUrl: MICHAIL_LOGO_DATA_URL,
    imageBase64: MICHAIL_LOGO_PNG_BASE64,
    label: "Dark MG mark",
  };
}

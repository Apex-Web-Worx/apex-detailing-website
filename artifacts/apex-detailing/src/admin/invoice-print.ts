const PRINT_LAYOUT_CSS = `
  html, body { width: 816px !important; margin: 28px !important; background: #fff !important; }
  .table-wrap { display: block !important; overflow: visible !important; }
  .lines-mobile { display: none !important; }
  .brand img.apex { width: 84px !important; height: 98px !important; }
  .certs img { height: 64px !important; width: auto !important; max-width: 220px !important; }
  img { max-width: 100%; }
`;

/** Keep invoice CSS inside the print sheet so it cannot restyle Admin. */
export function scopeInvoiceCss(css: string): string {
  return css.replace(/\bbody\b/g, "#invoice-print-root .invoice-print-sheet");
}

/** Phones and home-screen Admin apps cannot use the desktop print dialog reliably. */
export function prefersPhoneInvoiceActions(): boolean {
  if (typeof window === "undefined") return false;
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    window.matchMedia("(display-mode: minimal-ui)").matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const narrow = window.matchMedia("(max-width: 820px)").matches;
  const mobileUa = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || "");
  return standalone || coarse || narrow || mobileUa;
}

function waitForImages(doc: Document): Promise<void> {
  return Promise.all(
    [...doc.images].map((img) =>
      img.complete
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            img.addEventListener("load", () => resolve(), { once: true });
            img.addEventListener("error", () => resolve(), { once: true });
          }),
    ),
  ).then(() => undefined);
}

function withPrintLayout(html: string): string {
  if (html.includes("</style>")) {
    return html.replace("</style>", `${PRINT_LAYOUT_CSS}</style>`);
  }
  return html.replace("</head>", `<style>${PRINT_LAYOUT_CSS}</style></head>`);
}

export type InvoicePdfResult = {
  blob: Blob;
  previewUrl: string;
};

/** Render the invoice as a letter PDF the phone can print or send. */
export async function buildInvoicePdf(html: string): Promise<InvoicePdfResult> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import("html2canvas"),
    import("jspdf"),
  ]);

  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.cssText =
    "position:fixed;left:-12000px;top:0;width:816px;height:200px;border:0;background:#fff;";
  document.body.appendChild(iframe);

  try {
    const doc = iframe.contentDocument;
    if (!doc) throw new Error("Could not prepare invoice PDF");
    doc.open();
    doc.write(withPrintLayout(html));
    doc.close();
    await waitForImages(doc);
    await new Promise((resolve) => window.setTimeout(resolve, 50));
    iframe.style.height = "0px";
    const contentHeight = Math.max(doc.body.scrollHeight, doc.documentElement.scrollHeight, 1);
    iframe.style.height = `${contentHeight}px`;

    const canvas = await html2canvas(doc.body, {
      scale: 2,
      backgroundColor: "#ffffff",
      windowWidth: 816,
      useCORS: true,
    });

    const pdf = new jsPDF({ unit: "pt", format: "letter" });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const margin = 24;
    const maxW = pageW - margin * 2;
    const maxH = pageH - margin * 2;
    let drawW = maxW;
    let drawH = (canvas.height / canvas.width) * drawW;
    if (drawH > maxH) {
      drawH = maxH;
      drawW = (canvas.width / canvas.height) * drawH;
    }
    const previewUrl = canvas.toDataURL("image/jpeg", 0.92);
    pdf.addImage(previewUrl, "JPEG", (pageW - drawW) / 2, margin, drawW, drawH);
    return { blob: pdf.output("blob"), previewUrl };
  } finally {
    iframe.remove();
  }
}

export async function shareInvoiceFile(
  file: File,
  title: string,
  text: string,
): Promise<"shared" | "unsupported" | "aborted"> {
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ title, text, files: [file] });
      return "shared";
    }
    return "unsupported";
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") return "aborted";
    throw err;
  }
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

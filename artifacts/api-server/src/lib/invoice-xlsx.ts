import { deflateRawSync } from "node:zlib";

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]!;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function u16(n: number): Buffer {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(n >>> 0, 0);
  return b;
}
function u32(n: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n >>> 0, 0);
  return b;
}

/** Minimal ZIP (deflate) so Excel can open the workbook without extra deps. */
function zipStore(files: Array<{ name: string; data: Buffer }>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, "utf8");
    const compressed = deflateRawSync(file.data);
    const crc = crc32(file.data);
    const local = Buffer.concat([
      Buffer.from([0x50, 0x4b, 0x03, 0x04]),
      u16(20),
      u16(0),
      u16(8),
      u16(0),
      u16(0),
      u32(crc),
      u32(compressed.length),
      u32(file.data.length),
      u16(name.length),
      u16(0),
      name,
      compressed,
    ]);
    const central = Buffer.concat([
      Buffer.from([0x50, 0x4b, 0x01, 0x02]),
      u16(20),
      u16(20),
      u16(0),
      u16(8),
      u16(0),
      u16(0),
      u32(crc),
      u32(compressed.length),
      u32(file.data.length),
      u16(name.length),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(0),
      u32(offset),
      name,
    ]);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const centralDir = Buffer.concat(centrals);
  const end = Buffer.concat([
    Buffer.from([0x50, 0x4b, 0x05, 0x06]),
    u16(0),
    u16(0),
    u16(files.length),
    u16(files.length),
    u32(centralDir.length),
    u32(offset),
    u16(0),
  ]);
  return Buffer.concat([...locals, centralDir, end]);
}

function xmlEscape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function colLetter(n: number): string {
  let s = "";
  let x = n;
  while (x > 0) {
    const m = (x - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s;
}

export type InvoiceXlsxInput = {
  fromName: string;
  fromAddress: string;
  phone: string;
  taxId: string;
  accountInfo: string;
  billTo: string;
  invoiceNo: number;
  invoiceDate: string;
  lines: Array<{
    dateLabel: string;
    description: string;
    hoursLabel: string;
    rate: number;
    total: number;
  }>;
  grandTotal: number;
  clientLabel?: string;
};

export type InvoiceXlsxLogos = {
  apex?: Buffer;
  cerakote?: Buffer;
  proTeam?: Buffer;
};

/** Hawerz-style invoice workbook: logo, FROM, BILL TO, PROJECT DETAILS, TOTAL. */
export function buildInvoiceXlsx(
  doc: InvoiceXlsxInput,
  logoPng?: Buffer | InvoiceXlsxLogos,
): Buffer {
  const logos: InvoiceXlsxLogos =
    logoPng && !Buffer.isBuffer(logoPng) ? logoPng : { apex: logoPng as Buffer | undefined };
  const apex = logos.apex;
  const rows: string[][] = [];
  const push = (...cells: string[]) => rows.push(cells);

  if (apex?.length || logos.cerakote?.length || logos.proTeam?.length) {
    // Leave room for the letterhead marks in row 1.
    push("");
    push("");
    push("");
  }
  if (doc.clientLabel) push(`Client: ${doc.clientLabel}`);
  push(doc.fromName);
  for (const line of doc.fromAddress.split(/\r?\n/).filter(Boolean)) push(line);
  if (doc.phone) push(doc.phone);
  if (doc.taxId) push(`Federal Tax ID - ${doc.taxId}`);
  push("");
  push(doc.invoiceDate, "", "", "INVOICE NO. " + doc.invoiceNo);
  push("");
  push("BILL TO");
  for (const line of doc.billTo.split(/\r?\n/).filter(Boolean)) push(line);
  push("");
  push("PROJECT DETAILS");
  push("", "DESCRIPTION OF WORK", "Hours", "RATE", "TOTAL");
  for (const line of doc.lines) {
    push(
      line.dateLabel,
      line.description,
      line.hoursLabel,
      line.rate.toFixed(2),
      line.total.toFixed(2),
    );
  }
  push("");
  push("", "", "", "TOTAL", doc.grandTotal.toFixed(2));
  if (doc.accountInfo) push(`Account information: ${doc.accountInfo}`);
  push("");
  push("THANK YOU");

  const sheetRows = rows
    .map((cells, r) => {
      const cols = cells
        .map((value, c) => {
          const ref = `${colLetter(c + 1)}${r + 1}`;
          const numeric = /^-?\d+(\.\d+)?$/.test(value);
          if (numeric && value !== "") {
            return `<c r="${ref}"><v>${value}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"><is><t>${xmlEscape(value)}</t></is></c>`;
        })
        .join("");
      return `<row r="${r + 1}">${cols}</row>`;
    })
    .join("");

  const hasLogos = !!(apex?.length || logos.cerakote?.length || logos.proTeam?.length);
  const drawingTag = hasLogos
    ? `<drawing xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rId1"/>`
    : "";
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetData>${sheetRows}</sheetData>${drawingTag}</worksheet>`;

  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Invoice" sheetId="1" r:id="rId1"/></sheets></workbook>`;

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;

  const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`;

  const contentTypes = hasLogos
    ? `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>`
    : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`;

  const files: Array<{ name: string; data: Buffer }> = [
    { name: "[Content_Types].xml", data: Buffer.from(contentTypes, "utf8") },
    { name: "_rels/.rels", data: Buffer.from(rels, "utf8") },
    { name: "xl/workbook.xml", data: Buffer.from(workbook, "utf8") },
    { name: "xl/_rels/workbook.xml.rels", data: Buffer.from(wbRels, "utf8") },
    { name: "xl/worksheets/sheet1.xml", data: Buffer.from(sheet, "utf8") },
  ];

  if (hasLogos) {
    const pics: Array<{ id: number; name: string; file: string; col: number; cx: number; cy: number; data: Buffer }> = [];
    if (apex?.length) {
      pics.push({ id: 1, name: "Apex Detailing", file: "logo.png", col: 0, cx: 1238250, cy: 1238250, data: apex });
    }
    if (logos.cerakote?.length) {
      pics.push({ id: 2, name: "Cerakote", file: "cerakote.png", col: 2, cx: 1600000, cy: 820000, data: logos.cerakote });
    }
    if (logos.proTeam?.length) {
      pics.push({ id: 3, name: "Pro Team", file: "proteam.png", col: 3, cx: 1400000, cy: 900000, data: logos.proTeam });
    }
    if (pics.length === 0) {
      return zipStore(files);
    }
    const sheetRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>`;
    const drawingRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${pics
      .map(
        (p) =>
          `<Relationship Id="rId${p.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${p.file}"/>`,
      )
      .join("")}</Relationships>`;
    const anchors = pics
      .map(
        (p) =>
          `<xdr:oneCellAnchor><xdr:from><xdr:col>${p.col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="${p.cx}" cy="${p.cy}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${p.id}" name="${p.name}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="rId${p.id}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${p.cx}" cy="${p.cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`,
      )
      .join("");
    const drawing = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${anchors}</xdr:wsDr>`;
    files.push(
      { name: "xl/worksheets/_rels/sheet1.xml.rels", data: Buffer.from(sheetRels, "utf8") },
      { name: "xl/drawings/drawing1.xml", data: Buffer.from(drawing, "utf8") },
      { name: "xl/drawings/_rels/drawing1.xml.rels", data: Buffer.from(drawingRels, "utf8") },
      ...pics.map((p) => ({ name: `xl/media/${p.file}`, data: p.data })),
    );
  }

  return zipStore(files);
}

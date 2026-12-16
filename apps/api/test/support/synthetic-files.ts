import { crc32, deflateRawSync, deflateSync } from "node:zlib";

/**
 * Synthetic PNG, JPEG, ZIP, XLSX and CSV bytes, made in code for the tests of
 * the upload. None is a real person's file, and none needs a library to read:
 * the sniffers and the reader are what the tests try these against.
 */

const u16 = (value: number): Buffer => {
  const out = Buffer.alloc(2);
  out.writeUInt16BE(value);
  return out;
};

const u32 = (value: number): Buffer => {
  const out = Buffer.alloc(4);
  out.writeUInt32BE(value >>> 0);
  return out;
};

function pngChunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  return Buffer.concat([u32(data.length), body, u32(crc32(body))]);
}

export interface PngOptions {
  readonly width?: number;
  readonly height?: number;
  /** Bytes put into the IDAT chunk, so that two files differ. */
  readonly extra?: string;
}

/** A PNG: signature, IHDR, one IDAT of one grey row, IEND. The size is declared, not drawn. */
export function makePng(options: PngOptions = {}): Buffer {
  const width = options.width ?? 2;
  const height = options.height ?? 2;
  const header = Buffer.concat([
    u32(width),
    u32(height),
    Buffer.from([8, 0, 0, 0, 0]),
  ]);
  const row = Buffer.concat([
    Buffer.from([0]),
    Buffer.alloc(Math.min(width, 64), 128),
  ]);
  const data = deflateSync(
    Buffer.concat([row, Buffer.from(options.extra ?? "")]),
  );
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", data),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

export interface JpegOptions {
  readonly width?: number;
  readonly height?: number;
  readonly extra?: string;
}

/** A JPEG: SOI, a JFIF segment, a baseline frame header, a scan, EOI. */
export function makeJpeg(options: JpegOptions = {}): Buffer {
  const jfif = Buffer.concat([
    Buffer.from([0xff, 0xe0]),
    u16(16),
    Buffer.from("JFIF\0", "latin1"),
    Buffer.from([1, 1, 0, 0, 1, 0, 1, 0, 0]),
  ]);
  const frame = Buffer.concat([
    Buffer.from([0xff, 0xc0]),
    u16(17),
    Buffer.from([8]),
    u16(options.height ?? 2),
    u16(options.width ?? 2),
    Buffer.from([3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0]),
  ]);
  const scan = Buffer.concat([
    Buffer.from([0xff, 0xda]),
    u16(12),
    Buffer.from([3, 1, 0, 2, 0, 3, 0, 0, 63, 0]),
    // Entropy-coded data: no 0xFF in it, so no marker is read out of it.
    Buffer.from(`scan ${options.extra ?? ""}`, "latin1"),
  ]);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    jfif,
    frame,
    scan,
    Buffer.from([0xff, 0xd9]),
  ]);
}

export interface ZipEntry {
  readonly name: string;
  readonly data: Buffer | string;
  /** Stored as is, not deflated. */
  readonly stored?: boolean;
  /** What the directory says the entry unpacks to, when it is to lie. */
  readonly declaredSize?: number;
}

/** A ZIP archive written by hand, with its central directory. The sizes may be made to lie. */
export function makeZip(entries: readonly ZipEntry[]): Buffer {
  const locals: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const raw = Buffer.from(entry.data);
    const packed = entry.stored === true ? raw : deflateRawSync(raw);
    const method = entry.stored === true ? 0 : 8;
    const name = Buffer.from(entry.name, "utf8");
    const declared = entry.declaredSize ?? raw.length;
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(declared, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(declared, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, packed);
    directory.push(central, name);
    offset += local.length + name.length + packed.length;
  }
  const directoryBytes = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directoryBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directoryBytes, end]);
}

export type SheetCell =
  | string
  | number
  | null
  /** A formula with the value it last had: the reader takes the value and never evaluates. */
  | { readonly formula: string; readonly cached: number | string };

export interface SheetSpec {
  readonly name: string;
  readonly rows: readonly (readonly SheetCell[])[];
  /** Merged ranges such as "A1:B1". */
  readonly merges?: readonly string[];
  /** The sheet is hidden in the workbook. */
  readonly hidden?: boolean;
}

const xml = (text: string): string =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function columnName(index: number): string {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  }
  return name;
}

function sheetXml(sheet: SheetSpec): string {
  const rows = sheet.rows
    .map((cells, rowIndex) => {
      const body = cells
        .map((cell, colIndex) => {
          if (cell === null) return "";
          const ref = `${columnName(colIndex)}${String(rowIndex + 1)}`;
          if (typeof cell === "number") {
            return `<c r="${ref}"><v>${String(cell)}</v></c>`;
          }
          if (typeof cell === "string") {
            return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(cell)}</t></is></c>`;
          }
          const text = typeof cell.cached === "string";
          return `<c r="${ref}"${text ? ' t="str"' : ""}><f>${xml(cell.formula)}</f><v>${xml(String(cell.cached))}</v></c>`;
        })
        .join("");
      return `<row r="${String(rowIndex + 1)}">${body}</row>`;
    })
    .join("");
  const merges =
    sheet.merges === undefined || sheet.merges.length === 0
      ? ""
      : `<mergeCells count="${String(sheet.merges.length)}">${sheet.merges
          .map((range) => `<mergeCell ref="${range}"/>`)
          .join("")}</mergeCells>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData>${merges}</worksheet>`;
}

const MAIN_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml";

export interface WorkbookOptions {
  /** Entries added beside the workbook's own, such as a macro project. */
  readonly extraEntries?: readonly ZipEntry[];
  /** Appended to [Content_Types].xml as Default or Override elements. */
  readonly extraTypes?: string;
  /** The main part's content type, for a macro-enabled workbook. */
  readonly mainType?: string;
}

/** A small, valid XLSX made without a library, with the cells and merges given. */
export function makeWorkbook(
  sheets: readonly SheetSpec[],
  options: WorkbookOptions = {},
): Buffer {
  const overrides = sheets
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${String(i + 1)}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join("");
  const types = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${options.mainType ?? MAIN_TYPE}"/>${overrides}${options.extraTypes ?? ""}</Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets
    .map(
      (s, i) =>
        `<sheet name="${xml(s.name)}" sheetId="${String(i + 1)}"${s.hidden === true ? ' state="hidden"' : ""} r:id="rId${String(i + 1)}"/>`,
    )
    .join("")}</sheets></workbook>`;
  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets
    .map(
      (_, i) =>
        `<Relationship Id="rId${String(i + 1)}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${String(i + 1)}.xml"/>`,
    )
    .join("")}</Relationships>`;
  return makeZip([
    { name: "[Content_Types].xml", data: types },
    { name: "_rels/.rels", data: rels },
    { name: "xl/workbook.xml", data: workbook },
    { name: "xl/_rels/workbook.xml.rels", data: workbookRels },
    ...sheets.map((sheet, i) => ({
      name: `xl/worksheets/sheet${String(i + 1)}.xml`,
      data: sheetXml(sheet),
    })),
    ...(options.extraEntries ?? []),
  ]);
}

/** A CSV from rows of cells: plain text, comma separated, quoted where a cell needs it. */
export function makeCsv(
  rows: readonly (readonly string[])[],
  options: { readonly bom?: boolean; readonly eol?: string } = {},
): Buffer {
  const quote = (cell: string): string =>
    /[",\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell;
  const text = rows
    .map((row) => row.map(quote).join(","))
    .join(options.eol ?? "\r\n");
  return Buffer.concat([
    options.bom === true ? Buffer.from([0xef, 0xbb, 0xbf]) : Buffer.alloc(0),
    Buffer.from(`${text}${options.eol ?? "\r\n"}`, "utf8"),
  ]);
}

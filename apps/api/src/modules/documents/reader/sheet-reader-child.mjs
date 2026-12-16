// The entry of the process that reads a spreadsheet or a CSV. Like the PDF
// reader's, the API forks it with a low heap limit and kills it at a deadline:
// a workbook that declares small and unpacks large must cost one process, never
// the API. It speaks one message each way: the kind, the bytes and the caps in,
// one result out, as plain data. The parent checks the result with a schema.
//
// Formulas are read as the value the file last held for them, and nothing is
// evaluated. A merged range is read once, at its top left cell.

import { inflateRawSync } from "node:zlib";
import { parseCsv } from "./csv-parse.mjs";
import { packedBytesOf, readZipDirectory } from "./zip-directory.mjs";

const isCount = (value) => Number.isInteger(value) && value > 0;
/** The most columns one CSV record may have: wider than any sheet a person types. */
const CSV_MAX_COLUMNS = 200;
/** Records of a CSV are held to the same length cap the upload's sniffer used. */
const CSV_MAX_ROW_CHARS = 32_768;
const ENTRY_LIMIT = 500;

function validRequest(message) {
  const caps = message?.caps;
  return (
    message?.type === "read" &&
    (message.kind === "xlsx" || message.kind === "csv") &&
    message.bytes instanceof Uint8Array &&
    caps !== null &&
    typeof caps === "object" &&
    ["maxPages", "maxChars", "maxRows", "maxCells", "maxUnpackedBytes"].every(
      (name) => isCount(caps[name]),
    )
  );
}

const refused = (code) => ({
  type: "result",
  outcome: "refused",
  code,
  findings: [],
});

/** Collects cells under the caps. Past a cap the read is refused, never cut. */
class Collector {
  constructor(caps) {
    this.caps = caps;
    this.chars = 0;
    this.cells = 0;
  }

  /** The reason to stop, or null. */
  take(text) {
    this.cells += 1;
    this.chars += text.length;
    return this.cells > this.caps.maxCells || this.chars > this.caps.maxChars
      ? "too_much_text"
      : null;
  }
}

/** The text of one ExcelJS cell value, or null for a cell with nothing to read. */
function textOf(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "bigint")
    return String(value);
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (value instanceof Date) return value.toISOString();
  if (typeof value !== "object") return null;
  // A formula: its cached result, and never the formula's own text.
  if ("formula" in value || "sharedFormula" in value) {
    return "result" in value ? textOf(value.result) : null;
  }
  if ("richText" in value && Array.isArray(value.richText)) {
    return value.richText.map((part) => String(part.text ?? "")).join("");
  }
  if ("text" in value) return textOf(value.text);
  if ("error" in value) return String(value.error);
  return null;
}

/** The parts of a workbook unpack to what the directory says, within the cap. */
function checkUnpacked(bytes, caps) {
  const directory = readZipDirectory(bytes, ENTRY_LIMIT);
  if (!directory.ok) return "unreadable";
  let total = 0;
  for (const entry of directory.entries) {
    total += entry.size;
    if (total > caps.maxUnpackedBytes) return "too_large_unpacked";
    const packed = packedBytesOf(bytes, entry, directory.directoryOffset);
    if (packed === null) return "unreadable";
    if (entry.method === 0) {
      if (packed.length !== entry.size) return "unreadable";
      continue;
    }
    try {
      // Throws as soon as the entry passes the size the directory declared.
      const unpacked = inflateRawSync(packed, { maxOutputLength: entry.size });
      if (unpacked.length !== entry.size) return "unreadable";
    } catch (error) {
      return error?.code === "ERR_BUFFER_TOO_LARGE"
        ? "too_large_unpacked"
        : "unreadable";
    }
  }
  return null;
}

async function readWorkbook(bytes, caps) {
  const problem = checkUnpacked(bytes, caps);
  if (problem !== null) return refused(problem);
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(
      Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    );
  } catch {
    return refused("unreadable");
  }
  // An archive that ExcelJS opens but that has no sheet is not a workbook.
  if (workbook.worksheets.length === 0) return refused("unreadable");
  if (workbook.worksheets.length > caps.maxPages)
    return refused("too_many_pages");
  const collector = new Collector(caps);
  const pages = [];
  for (const sheet of workbook.worksheets) {
    const cells = [];
    let rowCount = 0;
    let maxRow = 0;
    let maxCol = 0;
    let stop = null;
    sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (stop !== null) return;
      rowCount += 1;
      if (rowCount > caps.maxRows) {
        stop = "too_much_text";
        return;
      }
      row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
        if (stop !== null) return;
        // The other cells of a merged range repeat the first one's value.
        if (cell.isMerged && cell.master.address !== cell.address) return;
        const text = textOf(cell.value);
        if (text === null || text.trim() === "") return;
        stop = collector.take(text);
        if (stop !== null) return;
        const hidden =
          sheet.state !== "visible" ||
          row.hidden === true ||
          sheet.getColumn(colNumber).hidden === true;
        cells.push({ row: rowNumber - 1, col: colNumber - 1, text, hidden });
        maxRow = Math.max(maxRow, rowNumber);
        maxCol = Math.max(maxCol, colNumber);
      });
    });
    if (stop !== null) return refused(stop);
    pages.push({
      pageNo: pages.length + 1,
      rows: maxRow,
      columns: maxCol,
      cells,
    });
  }
  return { type: "result", outcome: "read", pages };
}

function readCsv(bytes, caps) {
  const body =
    bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
      ? bytes.subarray(3)
      : bytes;
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(body);
  } catch {
    return refused("unreadable");
  }
  const parsed = parseCsv(text, {
    maxRows: caps.maxRows,
    maxColumns: CSV_MAX_COLUMNS,
    maxRowChars: CSV_MAX_ROW_CHARS,
  });
  if ("unterminated" in parsed) return refused("unreadable");
  if ("exceeded" in parsed) return refused("too_much_text");
  const collector = new Collector(caps);
  const cells = [];
  let maxCol = 0;
  let maxRow = 0;
  for (const [rowIndex, row] of parsed.rows.entries()) {
    for (const [colIndex, cell] of row.entries()) {
      if (cell.trim() === "") continue;
      const stop = collector.take(cell);
      if (stop !== null) return refused(stop);
      cells.push({ row: rowIndex, col: colIndex, text: cell, hidden: false });
      maxCol = Math.max(maxCol, colIndex + 1);
      maxRow = rowIndex + 1;
    }
  }
  return {
    type: "result",
    outcome: "read",
    pages: [{ pageNo: 1, rows: maxRow, columns: maxCol, cells }],
  };
}

function reply(message) {
  // Leave when the parent has the answer; it kills this process anyway.
  process.send(message, () => process.exit(0));
}

process.once("message", (message) => {
  if (!validRequest(message)) {
    reply({ type: "result", outcome: "error", code: "bad_request" });
    return;
  }
  const run =
    message.kind === "csv"
      ? Promise.resolve().then(() => readCsv(message.bytes, message.caps))
      : readWorkbook(message.bytes, message.caps);
  run.then(reply, () => {
    reply({ type: "result", outcome: "error", code: "reader_error" });
  });
});

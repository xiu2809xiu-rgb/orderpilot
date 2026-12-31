import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import {
  makeCsv,
  makeWorkbook,
  makeZip,
} from "../../../../test/support/synthetic-files.js";
import { parseCsv } from "./csv-parse.mjs";
import { ReaderFailedError } from "./pdf-reader-process.js";
import {
  SheetReaderProcess,
  type SheetReaderSettings,
} from "./sheet-reader-process.js";

const SETTINGS: SheetReaderSettings = {
  maxPages: 5,
  maxChars: 10_000,
  maxRows: 100,
  maxCells: 500,
  maxUnpackedBytes: 8 * 1_048_576,
  timeoutMs: 20_000,
  heapMb: 256,
};
const reader = (over: Partial<SheetReaderSettings> = {}) =>
  new SheetReaderProcess({ ...SETTINGS, ...over });

const cellsOf = (result: Awaited<ReturnType<SheetReaderProcess["read"]>>) => {
  if (result.kind !== "read") throw new Error(`refused: ${result.code}`);
  return result.pages.map((page) =>
    page.cells.map((c) => [c.row, c.col, c.text]),
  );
};

describe("parseCsv", () => {
  const limits = { maxRows: 10, maxColumns: 5, maxRowChars: 100 };

  it("reads quoted fields, doubled quotes, commas and line breaks inside quotes, in any line ending", () => {
    const parsed = parseCsv(
      'a,"b,1","say ""hi"""\r\n"two\nlines",x\rlast',
      limits,
    );
    expect(parsed).toEqual({
      rows: [["a", "b,1", 'say "hi"'], ["two\nlines", "x"], ["last"]],
    });
  });

  it("keeps empty cells and a trailing comma, and ends on a final line break without a ghost row", () => {
    expect(parseCsv("a,,c,\n1,2\n", limits)).toEqual({
      rows: [
        ["a", "", "c", ""],
        ["1", "2"],
      ],
    });
    expect(parseCsv("", limits)).toEqual({ rows: [] });
  });

  it("says which cap it went past, and when a quote is never closed", () => {
    expect(parseCsv("a\n".repeat(11), limits)).toEqual({ exceeded: "rows" });
    expect(parseCsv("a,b,c,d,e,f\n", limits)).toEqual({ exceeded: "columns" });
    expect(parseCsv("x".repeat(101), limits)).toEqual({
      exceeded: "row_chars",
    });
    expect(parseCsv('a,"open', limits)).toEqual({ unterminated: true });
  });
});

describe("SheetReaderProcess on a CSV", () => {
  it("reads each non-empty cell with its row and column, as one sheet", async () => {
    const csv = makeCsv(
      [
        ["Part", "Description", "Qty"],
        ["SYN-1", 'A "quoted", comma', "4"],
        ["", "two\nlines", ""],
      ],
      { bom: true },
    );
    const result = await reader().read("csv", csv);
    expect(cellsOf(result)).toEqual([
      [
        [0, 0, "Part"],
        [0, 1, "Description"],
        [0, 2, "Qty"],
        [1, 0, "SYN-1"],
        [1, 1, 'A "quoted", comma'],
        [1, 2, "4"],
        [2, 1, "two\nlines"],
      ],
    ]);
    expect(result.kind === "read" && result.pages[0]).toMatchObject({
      pageNo: 1,
      rows: 3,
      columns: 3,
    });
  });

  it("refuses a CSV past the row, cell or character cap, and one that is not UTF-8", async () => {
    const rows = Array.from({ length: 6 }, (_, i) => [`r${String(i)}`, "x"]);
    expect(await reader({ maxRows: 5 }).read("csv", makeCsv(rows))).toEqual({
      kind: "refused",
      code: "too_much_text",
    });
    expect(await reader({ maxCells: 11 }).read("csv", makeCsv(rows))).toEqual({
      kind: "refused",
      code: "too_much_text",
    });
    expect(await reader({ maxChars: 9 }).read("csv", makeCsv(rows))).toEqual({
      kind: "refused",
      code: "too_much_text",
    });
    expect(
      await reader().read("csv", Buffer.from([0x61, 0x2c, 0xff, 0x0a])),
    ).toEqual({ kind: "refused", code: "unreadable" });
  });
});

describe("SheetReaderProcess on an XLSX", () => {
  it("reads each sheet as a page, with the row and column of each cell, numbers as text", async () => {
    const book = makeWorkbook([
      {
        name: "PO",
        rows: [
          ["Part", "Qty"],
          ["SYN-1", 4],
          [null, 12.5],
        ],
      },
      { name: "Notes", rows: [["Ship by air"]] },
    ]);
    const result = await reader().read("xlsx", book);
    expect(cellsOf(result)).toEqual([
      [
        [0, 0, "Part"],
        [0, 1, "Qty"],
        [1, 0, "SYN-1"],
        [1, 1, "4"],
        [2, 1, "12.5"],
      ],
      [[0, 0, "Ship by air"]],
    ]);
    expect(
      result.kind === "read" &&
        result.pages.map((p) => [p.pageNo, p.rows, p.columns]),
    ).toEqual([
      [1, 3, 2],
      [2, 1, 1],
    ]);
  });

  it("reads a NUL character, which a workbook's list of texts writes as _x0000_, as one that cannot be read", async () => {
    const book = new ExcelJS.Workbook();
    book.addWorksheet("PO").addRow(["SYN_x0000_1", 4]);
    const bytes = new Uint8Array(await book.xlsx.writeBuffer());
    expect(cellsOf(await reader().read("xlsx", bytes))).toEqual([
      [
        [0, 0, "SYN\ufffd1"],
        [0, 1, "4"],
      ],
    ]);
  });

  it("reads a formula as its cached value and never evaluates it", async () => {
    const book = makeWorkbook([
      {
        name: "Totals",
        rows: [
          [2, 3, { formula: "A1+B1", cached: 99 }],
          [{ formula: 'CONCATENATE("a","b")', cached: "cached text" }],
        ],
      },
    ]);
    expect(cellsOf(await reader().read("xlsx", book))).toEqual([
      [
        [0, 0, "2"],
        [0, 1, "3"],
        [0, 2, "99"],
        [1, 0, "cached text"],
      ],
    ]);
  });

  it("reads a merged range once, at its top left cell", async () => {
    const book = makeWorkbook([
      {
        name: "Header",
        rows: [
          ["Packing list", null, null],
          ["a", "b", "c"],
        ],
        merges: ["A1:C1"],
      },
    ]);
    expect(cellsOf(await reader().read("xlsx", book))).toEqual([
      [
        [0, 0, "Packing list"],
        [1, 0, "a"],
        [1, 1, "b"],
        [1, 2, "c"],
      ],
    ]);
  });

  it("reads a workbook that ExcelJS itself wrote, with a date, a boolean, a rich text cell and a hidden sheet", async () => {
    const workbook = new ExcelJS.Workbook();
    const visible = workbook.addWorksheet("Visible");
    visible.addRow(["Part", "Date", "Ok"]);
    visible.addRow(["SYN-9", new Date(Date.UTC(2026, 11, 1)), true]);
    visible.getCell("D2").value = {
      richText: [{ text: "rich " }, { text: "words" }],
    };
    visible.getRow(1).hidden = true;
    const secret = workbook.addWorksheet("Secret");
    secret.addRow(["hidden sheet text"]);
    secret.state = "hidden";
    const book = Buffer.from(await workbook.xlsx.writeBuffer());
    const result = await reader().read("xlsx", book);
    if (result.kind !== "read") throw new Error(result.code);
    const flat = result.pages.flatMap((page) =>
      page.cells.map((c) => [page.pageNo, c.row, c.col, c.text, c.hidden]),
    );
    expect(flat).toEqual([
      [1, 0, 0, "Part", true],
      [1, 0, 1, "Date", true],
      [1, 0, 2, "Ok", true],
      [1, 1, 0, "SYN-9", false],
      [1, 1, 1, "2026-12-01T00:00:00.000Z", false],
      [1, 1, 2, "TRUE", false],
      [1, 1, 3, "rich words", false],
      [2, 0, 0, "hidden sheet text", true],
    ]);
  });

  it("refuses a workbook past the sheet, row, cell or character cap", async () => {
    const sheets = Array.from({ length: 3 }, (_, i) => ({
      name: `S${String(i)}`,
      rows: [
        ["a", "b"],
        ["c", "d"],
      ],
    }));
    const book = makeWorkbook(sheets);
    for (const over of [
      { maxPages: 2 },
      { maxRows: 1 },
      { maxCells: 11 },
      { maxChars: 5 },
    ]) {
      const result = await reader({
        ...over,
        maxRows: over.maxRows ?? 50,
      }).read("xlsx", book);
      expect(result.kind, JSON.stringify(over)).toBe("refused");
    }
    expect(await reader({ maxPages: 2 }).read("xlsx", book)).toEqual({
      kind: "refused",
      code: "too_many_pages",
    });
    expect(await reader({ maxCells: 11 }).read("xlsx", book)).toEqual({
      kind: "refused",
      code: "too_much_text",
    });
  });

  it("refuses an entry that unpacks to more than the directory says, and one that unpacks past the cap", async () => {
    const lying = makeWorkbook([{ name: "A", rows: [["x"]] }], {
      extraEntries: [
        {
          name: "xl/pad.xml",
          data: Buffer.alloc(2_000_000, 0x61),
          declaredSize: 1_000,
        },
      ],
    });
    expect(await reader().read("xlsx", lying)).toEqual({
      kind: "refused",
      code: "too_large_unpacked",
    });
    const big = makeWorkbook([{ name: "A", rows: [["x"]] }], {
      extraEntries: [
        { name: "xl/pad.xml", data: Buffer.alloc(2_000_000, 0x61) },
      ],
    });
    expect(
      await reader({ maxUnpackedBytes: 1_000_000 }).read("xlsx", big),
    ).toEqual({
      kind: "refused",
      code: "too_large_unpacked",
    });
  });

  it("refuses bytes that are not a workbook", async () => {
    for (const body of [
      Buffer.from("not a zip at all"),
      makeZip([{ name: "readme.txt", data: "hello" }]),
    ]) {
      const result = await reader().read("xlsx", body);
      expect(result).toMatchObject({ kind: "refused" });
    }
  });

  it("fails with a reason when the deadline passes", async () => {
    const slow = reader({ timeoutMs: 1 });
    await expect(
      slow.read("xlsx", makeWorkbook([{ name: "A", rows: [["x"]] }])),
    ).rejects.toBeInstanceOf(ReaderFailedError);
  });
});

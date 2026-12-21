import { describe, expect, it } from "vitest";
import {
  makeJpeg,
  makeWorkbook,
  makeZip,
} from "../../../../test/support/synthetic-files.js";
import { XlsxSniffer } from "./xlsx-sniffer.js";

const sniffer = new XlsxSniffer();
const sheet = {
  name: "PO",
  rows: [
    ["Part", "Qty"],
    ["SYN-1", 4],
  ],
};
const refusal = (code: string, matched?: string) => ({
  ok: false,
  code,
  ...(matched === undefined ? {} : { matched }),
});

describe("XlsxSniffer", () => {
  it("passes a workbook with its content types, its workbook part and a sheet", () => {
    expect(sniffer.sniff(makeWorkbook([sheet]))).toEqual({ ok: true });
    expect(
      sniffer.sniff(makeWorkbook([sheet, { ...sheet, name: "Two" }])),
    ).toEqual({
      ok: true,
    });
  });

  it("calls no bytes at all empty", () => {
    expect(sniffer.sniff(Buffer.alloc(0))).toEqual({
      ok: false,
      code: "empty",
    });
  });

  it("refuses a renamed program, a picture and plain text as not a workbook", () => {
    for (const body of [
      Buffer.concat([Buffer.from("MZ"), Buffer.alloc(600, 0x90)]),
      makeJpeg(),
      Buffer.from("just some words, long enough to be a file of its own"),
    ]) {
      expect(sniffer.sniff(body)).toMatchObject({
        ok: false,
        code: "not_xlsx",
      });
    }
  });

  it("refuses a ZIP that is not a workbook, and a workbook cut off before its directory", () => {
    const notWorkbook = makeZip([{ name: "readme.txt", data: "hello" }]);
    expect(sniffer.sniff(notWorkbook)).toMatchObject({
      ok: false,
      code: "not_xlsx",
    });
    const onlyContentTypes = makeZip([
      { name: "[Content_Types].xml", data: "<Types/>" },
    ]);
    expect(sniffer.sniff(onlyContentTypes)).toMatchObject({
      ok: false,
      code: "not_xlsx",
    });
    const whole = makeWorkbook([sheet]);
    expect(sniffer.sniff(whole.subarray(0, whole.length - 40))).toMatchObject({
      ok: false,
      code: "not_xlsx",
    });
  });

  it("refuses a workbook that holds a macro project, however the macro is named", () => {
    const withBin = makeWorkbook([sheet], {
      extraEntries: [{ name: "xl/vbaProject.bin", data: "macro" }],
    });
    expect(sniffer.sniff(withBin)).toEqual(refusal("macro", "vba_project"));
    const upperCase = makeWorkbook([sheet], {
      extraEntries: [{ name: "XL/VBAPROJECT.BIN", data: "macro" }],
    });
    expect(sniffer.sniff(upperCase)).toEqual(refusal("macro", "vba_project"));
    const enabledType = makeWorkbook([sheet], {
      mainType: "application/vnd.ms-excel.sheet.macroEnabled.main+xml",
    });
    expect(sniffer.sniff(enabledType)).toEqual(
      refusal("macro", "macro_enabled"),
    );
    const embedded = makeWorkbook([sheet], {
      extraEntries: [{ name: "xl/embeddings/oleObject1.bin", data: "ole" }],
    });
    expect(sniffer.sniff(embedded)).toEqual(
      refusal("macro", "embedded_object"),
    );
  });

  it("refuses an archive whose end record hides a second directory in its comment", () => {
    // The real end record's comment holds a second end record that points at a directory
    // listing a macro. JSZip, which ExcelJS uses, takes the LAST end record in the file, so
    // the sniffer must not judge a different directory than the one the parser opens.
    const withMacro = makeWorkbook([sheet], {
      extraEntries: [{ name: "xl/vbaProject.bin", data: "macro" }],
    });
    const fakeEnd = withMacro.subarray(withMacro.length - 22);
    const directoryAt = fakeEnd.readUInt32LE(16);
    const directory = withMacro.subarray(directoryAt, withMacro.length - 22);
    // Keep only the five records of the directory as the "real" one.
    let cut = 0;
    for (let i = 0; i < 5; i += 1) {
      cut +=
        46 +
        directory.readUInt16LE(cut + 28) +
        directory.readUInt16LE(cut + 30) +
        directory.readUInt16LE(cut + 32);
    }
    const shown = directory.subarray(0, cut);
    const realEnd = Buffer.from(fakeEnd);
    realEnd.writeUInt16LE(5, 8);
    realEnd.writeUInt16LE(5, 10);
    realEnd.writeUInt32LE(cut, 12);
    realEnd.writeUInt32LE(directoryAt + directory.length, 16);
    const trailing = Buffer.alloc(5, 0x20);
    realEnd.writeUInt16LE(fakeEnd.length + trailing.length, 20);
    const hidden = Buffer.concat([
      withMacro.subarray(0, directoryAt + directory.length),
      shown,
      realEnd,
      fakeEnd,
      trailing,
    ]);
    expect(sniffer.sniff(hidden)).toMatchObject({
      ok: false,
      code: "not_xlsx",
    });
  });

  it("refuses a zip bomb: sizes past the cap, a ratio past the cap, too many entries, an archive inside", () => {
    const hugeDeclared = makeWorkbook([sheet], {
      extraEntries: [
        { name: "xl/big.xml", data: "x", declaredSize: 60 * 1_048_576 },
      ],
    });
    expect(sniffer.sniff(hugeDeclared)).toEqual(
      refusal("zip_bomb", "unpacked_size"),
    );
    // Five MiB of one byte packs to a few kilobytes: a ratio no sheet has.
    const packedFlat = makeWorkbook([sheet], {
      extraEntries: [
        { name: "xl/flat.xml", data: Buffer.alloc(5 * 1_048_576, 0x61) },
      ],
    });
    expect(sniffer.sniff(packedFlat)).toEqual(refusal("zip_bomb", "ratio"));
    const manyEntries = makeWorkbook([sheet], {
      extraEntries: Array.from({ length: 600 }, (_, i) => ({
        name: `xl/media/n${String(i)}.xml`,
        data: "x",
      })),
    });
    expect(sniffer.sniff(manyEntries)).toEqual(refusal("zip_bomb", "entries"));
    const nested = makeWorkbook([sheet], {
      extraEntries: [{ name: "xl/inner.zip", data: "PK" }],
    });
    expect(sniffer.sniff(nested)).toEqual(
      refusal("zip_bomb", "nested_archive"),
    );
    const nestedByBytes = makeWorkbook([sheet], {
      extraEntries: [
        {
          name: "xl/media/picture1.bin",
          data: makeZip([{ name: "a", data: "b" }]),
          stored: true,
        },
      ],
    });
    expect(sniffer.sniff(nestedByBytes)).toEqual(
      refusal("zip_bomb", "nested_archive"),
    );
  });

  it("refuses an entry name that climbs out of the folder or starts at a root", () => {
    for (const name of [
      "../evil.xml",
      "xl/../../evil.xml",
      "/etc/evil.xml",
      "C:\\evil.xml",
      "xl\\sheet.xml",
    ]) {
      const body = makeWorkbook([sheet], {
        extraEntries: [{ name, data: "x" }],
      });
      expect(sniffer.sniff(body), name).toEqual(
        refusal("not_xlsx", "entry_name"),
      );
    }
  });

  it("refuses two entries of one name, and an encrypted entry", () => {
    const twice = makeWorkbook([sheet], {
      extraEntries: [{ name: "xl/workbook.xml", data: "<workbook/>" }],
    });
    expect(sniffer.sniff(twice)).toMatchObject({ ok: false, code: "not_xlsx" });
    const locked = Buffer.from(makeWorkbook([sheet]));
    // Set the encryption bit in the first central directory entry's flags.
    const at = locked.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    locked.writeUInt16LE(locked.readUInt16LE(at + 8) | 1, at + 8);
    expect(sniffer.sniff(locked)).toMatchObject({
      ok: false,
      code: "not_xlsx",
    });
  });
});

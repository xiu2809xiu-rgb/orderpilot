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

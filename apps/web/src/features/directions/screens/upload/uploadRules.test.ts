import { describe, expect, it } from "vitest";
import {
  checkFile,
  isSheetName,
  kindOfName,
  maxBytesOf,
  mediaTypeOf,
  precheck,
  sniff,
} from "./uploadRules";

const bytes = (...values: number[]) => new Uint8Array(values);
const PDF = bytes(0x25, 0x50, 0x44, 0x46, 0x2d);
const PNG = bytes(0x89, 0x50, 0x4e, 0x47);
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0);
const ZIP = bytes(0x50, 0x4b, 0x03, 0x04);
const TEXT = new TextEncoder().encode("item,qty\nA,1\n");

describe("what the first bytes say", () => {
  it("recognises each accepted type and plain text", () => {
    expect(sniff(PDF)).toBe("pdf");
    expect(sniff(PNG)).toBe("png");
    expect(sniff(JPEG)).toBe("jpeg");
    expect(sniff(ZIP)).toBe("xlsx");
    expect(sniff(TEXT)).toBe("text");
  });

  it("says nothing for binary it does not know", () => {
    expect(sniff(bytes(0x00, 0x01, 0x02))).toBeNull();
  });
});

describe("refusing a file by its name and size alone", () => {
  it("refuses a type that is not accepted", () => {
    expect(precheck("setup.exe", 100)).toBe("type");
    expect(precheck("notes", 100)).toBe("type");
  });

  it("refuses an empty file and one over the limit", () => {
    expect(precheck("a.pdf", 0)).toBe("empty");
    expect(precheck("a.pdf", maxBytesOf("pdf") + 1)).toBe("size");
    expect(precheck("a.pdf", maxBytesOf("pdf"))).toBeNull();
  });

  it("holds each kind to its own limit: 10 MB, 8 MB, 5 MB and 2 MB", () => {
    const MB = 1024 * 1024;
    expect(maxBytesOf("pdf")).toBe(10 * MB);
    for (const [name, mb] of [
      ["a.png", 8],
      ["a.jpg", 8],
      ["a.jpeg", 8],
      ["a.xlsx", 5],
      ["a.csv", 2],
    ] as const) {
      expect(precheck(name, mb * MB), name).toBeNull();
      expect(precheck(name, mb * MB + 1), name).toBe("size");
    }
  });

  it("names the media type the server wants for each kind, and finds a kind by a name", () => {
    expect(mediaTypeOf("png")).toBe("image/png");
    expect(mediaTypeOf("csv")).toBe("text/csv");
    expect(mediaTypeOf("xlsx")).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    expect(kindOfName("Scan.JPG")).toBe("jpeg");
    expect(kindOfName("notes")).toBeNull();
  });

  it("tells a spreadsheet or CSV by its name, whatever the case of its extension", () => {
    expect(isSheetName("book.XLSX")).toBe(true);
    expect(isSheetName("rows.csv")).toBe(true);
    expect(isSheetName("po.pdf")).toBe(false);
    expect(isSheetName("scan.png")).toBe(false);
    // A name with no extension is drawn as a PDF is (ADR 0082, decision 10).
    expect(isSheetName("PO 4501")).toBe(false);
  });
});

describe("accepting a file only when name, size and content agree", () => {
  it("accepts a real PDF, PNG, JPEG, XLSX and CSV", () => {
    expect(checkFile("po.pdf", 10, PDF)).toEqual({ ok: true, kind: "pdf" });
    expect(checkFile("scan.png", 10, PNG)).toEqual({ ok: true, kind: "png" });
    expect(checkFile("scan.JPG", 10, JPEG)).toEqual({ ok: true, kind: "jpeg" });
    expect(checkFile("book.xlsx", 10, ZIP)).toEqual({ ok: true, kind: "xlsx" });
    expect(checkFile("lines.csv", 10, TEXT)).toEqual({ ok: true, kind: "csv" });
  });

  it("refuses a name that claims a type its content is not", () => {
    expect(checkFile("invoice.pdf", 10, TEXT)).toEqual({
      ok: false,
      reason: "disguised",
      claimed: "pdf",
    });
    expect(checkFile("photo.png", 10, PDF).ok).toBe(false);
    expect(checkFile("lines.csv", 10, PDF).ok).toBe(false);
  });
});

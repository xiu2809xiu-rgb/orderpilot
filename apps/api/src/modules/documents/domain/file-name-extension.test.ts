import { describe, expect, it } from "vitest";
import { allowedTypeFor } from "./allowed-types.js";
import { fallbackNameFor, nameFitsType } from "./file-name.js";

const type = (mediaType: string) => {
  const found = allowedTypeFor(mediaType);
  if (found === undefined) throw new Error(mediaType);
  return found;
};

describe("nameFitsType", () => {
  it("takes a name whose extension is one of the kind's, in any case", () => {
    expect(nameFitsType("PO 4501.PDF", type("application/pdf"))).toBe(true);
    expect(nameFitsType("a.jpg", type("image/jpeg"))).toBe(true);
    expect(nameFitsType("a.JPEG", type("image/jpeg"))).toBe(true);
    expect(
      nameFitsType(
        "sheet.xlsx",
        type(
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        ),
      ),
    ).toBe(true);
    expect(nameFitsType("rows.csv", type("text/csv"))).toBe(true);
  });

  it("refuses a name whose extension is another kind's, a macro workbook's or a program's", () => {
    expect(nameFitsType("po.png", type("application/pdf"))).toBe(false);
    expect(nameFitsType("po.pdf", type("image/png"))).toBe(false);
    expect(nameFitsType("photo.jpg", type("image/png"))).toBe(false);
    expect(
      nameFitsType(
        "book.xlsm",
        type(
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        ),
      ),
    ).toBe(false);
    expect(nameFitsType("setup.exe", type("application/pdf"))).toBe(false);
    expect(nameFitsType("list.xls", type("text/csv"))).toBe(false);
  });

  it("takes a name with no extension, since the storage key never holds the name", () => {
    expect(nameFitsType("passwd", type("application/pdf"))).toBe(true);
    expect(nameFitsType("PO 4501 - Acme", type("image/png"))).toBe(true);
    expect(nameFitsType("", type("image/png"))).toBe(true);
  });

  it("reads the last dot, so a double extension is judged by its end", () => {
    expect(nameFitsType("po.pdf.exe", type("application/pdf"))).toBe(false);
    expect(nameFitsType("po.exe.pdf", type("application/pdf"))).toBe(true);
  });
});

describe("fallbackNameFor", () => {
  it("names a file with no usable name after its kind", () => {
    expect(fallbackNameFor(type("application/pdf"))).toBe("document.pdf");
    expect(fallbackNameFor(type("image/jpeg"))).toBe("document.jpg");
    expect(fallbackNameFor(type("text/csv"))).toBe("document.csv");
  });
});

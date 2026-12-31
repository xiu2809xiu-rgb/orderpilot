import { DOCUMENT_TYPES } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { PackFolder, packFileName, paperWords } from "./pack-names.js";

const nameOf = (number: string | null) =>
  new PackFolder().next("CUSTOMER_PO", number, "pdf");

describe("the name of a file in a pack", () => {
  it("says what it is, with its number, and the files count up", () => {
    const folder = new PackFolder();
    expect([
      folder.next("CUSTOMER_PO", "PO-LK-4100", "pdf"),
      folder.next("PROFORMA_INVOICE", "PI-20261203-0001", "pdf"),
      folder.next(null, null, "xlsx"),
      folder.next("OTHER", null, "jpg"),
    ]).toEqual([
      "01 Customer PO PO-LK-4100.pdf",
      "02 Proforma invoice PI-20261203-0001.pdf",
      "03 Document.xlsx",
      "04 Other document.jpg",
    ]);
  });

  it("is another one for two papers of one kind and one number", () => {
    const folder = new PackFolder();
    const names = [1, 2].map(() => folder.next("AWB", "157-1234", "pdf"));
    expect(new Set(names).size).toBe(2);
  });

  it.each([
    ["opens no folder", "4100/2026\\7", "4100-2026-7"],
    ["leaves its folder by no path", "../../Index", "Index"],
    [
      "hides no ending behind a turned direction",
      "4100\u202Egpj.exe",
      "4100-gpj.exe",
    ],
    ["holds nothing that Windows refuses", 'a:b*c?"d<e>|f', "a-b-c-d-e-f"],
    ["holds no control character", "41\u000000\n7", "41-00-7"],
    ["has one blank where the paper has many", "PO   4100", "PO 4100"],
    ["keeps the letters of any script", "采购 4100-Ä", "采购 4100-Ä"],
    ["ends with neither a blank nor a full stop", "4100. ", "4100"],
  ])("%s", (_name, number, written) => {
    expect(nameOf(number)).toBe(`01 Customer PO ${written}.pdf`);
  });

  it("is cut after forty characters, and never in the middle of one", () => {
    // Each of these letters is two units long.
    const long = "\u{20000}".repeat(60);
    expect(nameOf(long)).toBe(`01 Customer PO ${"\u{20000}".repeat(40)}.pdf`);
  });

  it("says nothing of a number that holds no letter or digit", () => {
    expect(nameOf("///")).toBe("01 Customer PO.pdf");
  });
});

it("has words for every kind of paper", () => {
  const all = DOCUMENT_TYPES.map(paperWords);
  expect(new Set(all).size).toBe(DOCUMENT_TYPES.length);
  expect(all.every((words) => /^[A-Z][A-Za-z ]+$/.test(words))).toBe(true);
});

it.each([
  ["month", "2026-12", "audit-pack-2026-12.zip"],
  ["order", "SO-20261231-0001", "audit-pack-SO-20261231-0001.zip"],
] as const)(
  "the pack of a %s is saved under its value",
  (kind, value, name) => {
    expect(packFileName({ kind, value })).toBe(name);
  },
);

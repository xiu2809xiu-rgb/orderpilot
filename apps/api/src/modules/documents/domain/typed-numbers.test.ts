import { describe, expect, it } from "vitest";
import { searchWays } from "./cabinet-search.js";
import { filingKey } from "./document-filing-record.js";
import { TypedNumbers, type CloseDocument } from "./typed-numbers.js";

/** What is filed of one paper, which trigrams brought up by every term unless it says another. */
const paper = ({
  poNo = null,
  documentNo = null,
  fileName = "scan.pdf",
  byNumber = [0, 1, 2, 3],
}: {
  readonly poNo?: string | null;
  readonly documentNo?: string | null;
  readonly fileName?: string;
  readonly byNumber?: readonly number[];
}): CloseDocument => ({
  id: "0198f2c8-0000-7000-8000-000000000001",
  byNumber,
  poKey: filingKey(poNo),
  documentNoKey: filingKey(documentNo),
  searchText: [
    fileName,
    "Quillon Trading Pte Ltd",
    poNo,
    documentNo,
    "packing list",
  ]
    .join(" ")
    .toLowerCase(),
});

/** Whether a paper stays near what was typed, looked for word by word and in one piece. */
const stays = (typed: string, filed: Parameters<typeof paper>[0]) =>
  searchWays(typed).some((terms) =>
    new TypedNumbers(terms).areAlmostIn(paper(filed)),
  );

describe("the numbers among what was typed", () => {
  it.each<[string, string, string]>([
    ["one wrong digit", "PO-BD-4390", "PO-BD-4380"],
    ["two wrong digits", "PO-BD-4399", "PO-BD-4380"],
    ["two digits that changed places", "PO-BD-3480", "PO-BD-4380"],
    ["two pairs that changed places", "PO-BD-3408", "PO-BD-4380"],
    ["a swapped pair and a wrong digit", "PO-BD-3489", "PO-BD-4380"],
    ["a digit too few", "PO-BD-438", "PO-BD-4380"],
    ["a digit too many", "PO-BD-43880", "PO-BD-4380"],
    ["a digit too few in the middle", "PO 400123", "PO-4500123"],
    ["a digit too many in the middle", "PO 45500123", "PO-4500123"],
    ["two wrong letters", "PO-LK-4380", "PO-BD-4380"],
    ["a slip, and no PO before it", "4500723", "PO-4500123"],
    ["a slip, and a PO that the paper leaves out", "PO 4500723", "4500123"],
    ["a slip, in one word", "po4500723", "PO-4500123"],
    ["a slip, after another word for a PO", "order 4500723", "PO-4500123"],
    ["a slip, and without its marks", "BC20260078", "BC/2026/0077"],
    ["two digits swapped, without its marks", "pobd3480", "PO-BD-4380"],
  ])("are almost in a paper with %s", (_, typed, poNo) => {
    expect(stays(typed, { poNo })).toBe(true);
    expect(stays(typed, { documentNo: poNo })).toBe(true);
  });

  it.each<[string, string, string]>([
    ["three wrong digits", "PO-BD-4999", "PO-BD-4380"],
    ["a wrong country and another number", "PO-LK-4999", "PO-BD-4380"],
    [
      "two pairs that changed places and a wrong digit",
      "PO-DB-3489",
      "PO-BD-4380",
    ],
    ["three digits too few", "PO-BD-4", "PO-BD-4380"],
    ["three digits too many", "PO-BD-4380111", "PO-BD-4380"],
    ["no more than the beginning", "PO 4500999", "PO-4500123"],
    ["no more than the beginning, in one word", "po4500999", "PO-4500123"],
    [
      "no more than the beginning, typed with blanks",
      "inv 2026 0912",
      "INV-2026-0034",
    ],
  ])("are another number than a paper's with %s", (_, typed, number) => {
    expect(stays(typed, { poNo: number })).toBe(false);
    expect(stays(typed, { documentNo: number })).toBe(false);
  });

  // A photo that nobody has read yet files no number: its name is all there is.
  it.each<[string, string, string]>([
    ["with a mark in it", "PO 4500723", "PO-4500123.png"],
    ["in one word", "PO 4500723", "PO4500123.png"],
    ["among others", "PO-BD-3480", "new PO-BD-4380 of Monday.pdf"],
    ["a part number", "HX-MK-705B", "HX-MK-750B.png"],
    ["the name of the file itself", "scan_0013.pdf", "scan_0031.pdf"],
  ])("are almost in the name of a file: %s", (_, typed, fileName) => {
    expect(stays(typed, { fileName })).toBe(true);
  });

  it("are not in the name of a file that holds another", () => {
    expect(stays("PO 4500999", { fileName: "PO-4500123.png" })).toBe(false);
    expect(stays("HX-MK-999C", { fileName: "HX-MK-750B.png" })).toBe(false);
  });

  it("are all looked for, and not only one of them", () => {
    const filed = { poNo: "PO-4500123", documentNo: "PK-5512" };
    expect(stays("4500723 PK-5521", filed)).toBe(true);
    expect(stays("4500723 PK-5999", filed)).toBe(false);
  });

  it("are not looked for where a paper came up by its type or by a part number", () => {
    const [terms = []] = searchWays("HX-MK-999C");
    const typed = new TypedNumbers(terms);
    expect(typed.areAlmostIn(paper({ byNumber: [0] }))).toBe(false);
    expect(typed.areAlmostIn(paper({ byNumber: [] }))).toBe(true);
  });

  it("are none in a name, nor in a number that has a name beside it", () => {
    const filed = { poNo: "PO-4500123" };
    expect(stays("quilon", filed)).toBe(true);
    expect(stays("PI", filed)).toBe(true);
    // In one piece: the name may be what came close.
    const inOnePiece = (typed: string) =>
      new TypedNumbers(searchWays(typed)[0] ?? []).areAlmostIn(paper(filed));
    expect(inOnePiece("quilon 99999")).toBe(true);
    expect(inOnePiece("PO 99999 quilon")).toBe(false);
  });
});

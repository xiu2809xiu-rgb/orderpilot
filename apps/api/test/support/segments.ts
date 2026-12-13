import type {
  Box,
  IndexedPage,
  Segment,
  SegmentFlag,
} from "../../src/modules/documents/domain/text-layer.js";
import type {
  ModelCell,
  PoModelAnswer,
} from "../../src/modules/documents/domain/extraction/po-model-schema.js";

// Pages of segments for tests of the extraction rules. Pure data, with no
// Prisma: that is why it is not documents.ts. The data is synthetic.

const ROW_HEIGHT = 0.04;

/** A segment on row `row`. Its box grows down the page with its row unless one is given. */
export function segment(
  n: number,
  row: number,
  text: string,
  box?: Box,
  flags: readonly SegmentFlag[] = [],
): Segment {
  return {
    id: `s${String(n)}`,
    row,
    text,
    box: box ?? [0.06, 0.05 + row * ROW_HEIGHT, 0.2, 0.02],
    fontSize: 10,
    flags,
  };
}

/** An A4 page of these segments. */
export function page(
  pageNo: number,
  segments: readonly Segment[],
): IndexedPage {
  return {
    pageNo,
    widthPt: 595.28,
    heightPt: 841.89,
    rotation: 0,
    characters: segments.reduce((sum, s) => sum + s.text.length, 0),
    segments,
  };
}

/** A segment placed by its left edge, as a table column would be. */
const cell = (n: number, row: number, x: number, text: string): Segment =>
  segment(n, row, text, [
    x,
    0.05 + row * ROW_HEIGHT,
    text.length * 0.008,
    0.02,
  ]);

/** One synthetic PO on one A4 page: two lines, a total and no subtotal. */
export const FIXTURE_PO: readonly IndexedPage[] = [
  page(1, [
    cell(1, 0, 0.06, "Zarnoth Trading Ltd"),
    cell(2, 0, 0.55, "PURCHASE ORDER"),
    cell(3, 1, 0.06, "PO-ZZ-1001"),
    cell(4, 1, 0.3, "30 Oct 2026"),
    cell(5, 1, 0.55, "USD"),
    cell(6, 2, 0.06, "ZZC-0001"),
    cell(7, 2, 0.3, "Ilse Varnham"),
    cell(8, 3, 0.06, "12 Synthetic Lane, Unit 2B"),
    cell(9, 3, 0.55, "Required by 16 Nov 2026"),
    cell(10, 4, 0.06, "Testport 10001"),
    cell(11, 4, 0.55, "FOB Singapore"),
    cell(12, 5, 0.06, "Freedonia"),
    cell(13, 5, 0.55, "Net 30 days"),
    cell(14, 6, 0.06, "ZZ-PART-1"),
    cell(15, 6, 0.22, "Synthetic widget"),
    cell(16, 6, 0.55, "10"),
    cell(17, 6, 0.68, "5.00"),
    cell(18, 6, 0.82, "50.00"),
    cell(19, 7, 0.06, "ZZ-PART-2"),
    cell(20, 7, 0.22, "Synthetic gadget"),
    cell(21, 7, 0.55, "2"),
    cell(22, 7, 0.68, "12.50"),
    cell(23, 7, 0.82, "25.00"),
    cell(24, 8, 0.68, "Total 75.00"),
  ]),
];

/** `FIXTURE_PO` with more segments on its page, from s25 on. */
export function hostilePo(...extra: readonly Segment[]): IndexedPage[] {
  return FIXTURE_PO.map((p) => ({
    ...p,
    segments: [...p.segments, ...extra],
  }));
}

const said = (text: string, ...at: string[]): ModelCell => ({
  text,
  at,
  certainty: "clear",
});

/** What an honest reader answers for `FIXTURE_PO`: each value cited where it is printed, all clear. */
export function cleanAnswer(): PoModelAnswer {
  return {
    header: {
      customerName: said("Zarnoth Trading Ltd", "s1"),
      customerNumber: said("ZZC-0001", "s6"),
      poNumber: said("PO-ZZ-1001", "s3"),
      poDate: said("30 Oct 2026", "s4"),
      requiredDate: said("16 Nov 2026", "s9"),
      currency: said("USD", "s5"),
      incoterms: said("FOB Singapore", "s11"),
      paymentTerms: said("Net 30 days", "s13"),
      billTo: said(
        "12 Synthetic Lane, Unit 2B\nTestport 10001\nFreedonia",
        "s8",
        "s10",
        "s12",
      ),
      shipTo: null,
      buyerContact: said("Ilse Varnham", "s7"),
    },
    lines: [
      {
        partNumber: said("ZZ-PART-1", "s14"),
        description: said("Synthetic widget", "s15"),
        quantity: said("10", "s16"),
        unitPrice: said("5.00", "s17"),
        amount: said("50.00", "s18"),
      },
      {
        partNumber: said("ZZ-PART-2", "s19"),
        description: said("Synthetic gadget", "s20"),
        quantity: said("2", "s21"),
        unitPrice: said("12.50", "s22"),
        amount: said("25.00", "s23"),
      },
    ],
    totals: {
      subtotal: null,
      tax: null,
      freight: null,
      total: said("75.00", "s24"),
    },
    warnings: [],
  };
}

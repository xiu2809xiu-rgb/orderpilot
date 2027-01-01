import type {
  SparkDocumentFind,
  SparkPaper,
} from "../../documents/document-spark-read.service.js";

export const PAPER_ID = "0198a3c2-4b1e-7c4a-9f10-2d3e4f5a6b7c";

/** Somebody who came in through the demo, which is who has the upload page. */
export const IN_THE_DEMO = { demo: true } as const;

/** An upload as a search finds it: a packing list that the AI read and nobody has confirmed. */
export const paperWith = (over: Partial<SparkPaper> = {}): SparkPaper => ({
  id: PAPER_ID,
  name: "scan_0032.pdf",
  type: "PACKING_LIST",
  documentNo: "PK-5512",
  poNo: "4500123",
  company: "Quillon Trading Pte Ltd",
  customerNo: "C-0036",
  documentDate: "2026-12-14",
  state: "needs_review",
  orderNo: null,
  foundParts: [],
  uploadedAt: new Date("2026-12-15T02:00:00Z"),
  readByAi: true,
  ...over,
});

type Found = Extract<SparkDocumentFind, { readonly kind: "found" }>;

/** What the gate answers when a search found these. */
export const findOf = (
  papers: readonly SparkPaper[],
  over: Partial<Found> = {},
): Found => ({
  kind: "found",
  papers,
  matched: papers.length,
  close: false,
  ...over,
});

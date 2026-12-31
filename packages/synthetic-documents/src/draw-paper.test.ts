import { createHash } from "node:crypto";
import {
  createSyntheticDataset,
  dateInSingapore,
} from "@orderpilot/synthetic-data";
import { describe, expect, it, vi } from "vitest";
import { Canvas } from "./canvas.js";
import { buildFacts } from "./facts.js";
import { printDate } from "./format.js";
import { DOCUMENT_KINDS, type DocumentKind } from "./model.js";
import { writeTextPdf } from "./pdf.js";
import { drawPaper } from "./render.js";
import { copiedTexts, readMetadata } from "./testing/pdf-reader.js";

const today = createSyntheticDataset({ referenceDate: "2026-12-31" });

/** Every paper that has come in and that this package can draw. */
const papers = today.orders.flatMap((order) =>
  order.documents.flatMap(({ type, number, receivedAt }) => {
    const kind = DOCUMENT_KINDS.find((one) => one === type);
    return kind && number && receivedAt
      ? [{ orderNo: order.header.no, order, kind, number, receivedAt }]
      : [];
  }),
);

describe("a paper drawn beside today's set", () => {
  it("has the number and the day that the set has for it, for every paper", () => {
    expect(papers.length).toBeGreaterThan(200);
    for (const { orderNo, order, kind, number, receivedAt } of papers) {
      const facts = buildFacts(today, orderNo, kind, "dataset");
      expect(facts.number, `${orderNo} ${kind}`).toBe(number);
      expect(facts.issueDate, `${orderNo} ${kind}`).toBe(
        kind === "CUSTOMER_PO"
          ? order.header.orderDate
          : dateInSingapore(receivedAt),
      );
    }
  });

  it("prints them, while a committed file keeps its own", async () => {
    const pi = papers.find((paper) => paper.kind === "PROFORMA_INVOICE");
    if (!pi) throw new Error("The set has a proforma invoice");
    const said = await copiedTexts(await drawPaper(today, pi.orderNo, pi.kind));
    expect(said).toContain(pi.number);
    expect(said).toContain(printDate(dateInSingapore(pi.receivedAt)));
    expect(buildFacts(today, pi.orderNo, pi.kind).number).not.toBe(pi.number);
  });
});

describe("papers drawn one after the other", () => {
  const plan: readonly (readonly [string, DocumentKind])[] = [
    // The letter alone is set in the serif face, and has no colon before its first full stop.
    ["SO-0119", "CUSTOMER_PO"],
    ["SO-0102", "CUSTOMER_PO"],
    ["SO-0001", "SALES_INVOICE"],
    ["SO-0051", "PROFORMA_INVOICE"],
    ["SO-0026", "PACKING_LIST"],
  ];

  /** The files of a process that has drawn nothing yet, by the paper. */
  async function drawnBy(order: typeof plan): Promise<Record<string, string>> {
    vi.resetModules();
    const fresh = await import("./render.js");
    const files: Record<string, string> = {};
    for (const [orderNo, kind] of order) {
      const bytes = await fresh.drawPaper(today, orderNo, kind);
      files[`${orderNo} ${kind}`] = createHash("sha256")
        .update(bytes)
        .digest("hex");
    }
    return files;
  }

  it("are the same files in whatever order they are drawn", async () => {
    expect(await drawnBy(plan.toReversed())).toEqual(await drawnBy(plan));
  });

  it("can be copied to the last full stop, whatever was measured before", async () => {
    vi.resetModules();
    const { Canvas: FreshCanvas } = await import("./canvas.js");
    const { writeTextPdf: write } = await import("./pdf.js");
    // The outline of a colon asks the font for its dots.
    new FreshCanvas().text("Total:", 40, 40, { font: "serif", size: 10 });
    const canvas = new FreshCanvas();
    canvas.text("1,040.50 of the first office", 40, 40, {
      font: "serif",
      size: 10,
    });
    const file = await write(canvas.pages, {
      title: "t",
      subject: "s",
      keywords: [],
    });
    expect(await copiedTexts(file)).toEqual(["1,040.50 of the first office"]);
  });
});

describe("writeTextPdf", () => {
  it("says who made a file that is not a synthetic paper, and when", async () => {
    const canvas = new Canvas();
    canvas.text("Index", 40, 40, { font: "sans", size: 10 });
    const file = await writeTextPdf(canvas.pages, {
      title: "Index",
      subject: "s",
      keywords: [],
      author: "OrderPilot",
      madeAt: new Date("2026-12-31T08:00:00.000Z"),
    });
    expect(await readMetadata(file)).toEqual({
      created: "2026-12-31T08:00:00.000Z",
      modified: "2026-12-31T08:00:00.000Z",
      producer: "OrderPilot",
    });
  });
});

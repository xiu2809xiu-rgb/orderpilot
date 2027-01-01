import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { purchaseOrderPdf } from "./purchase-order-pdf.js";

const ORDER = {
  number: "PO-7719",
  customer: "Vellamar Network Stores",
  item: "Dell Monitor 27-inch",
  quantity: 40,
};

/** Its lines from top to bottom, and how high the lowest one stands. */
async function linesOf(file: Uint8Array) {
  const opened = getDocument({ data: file.slice(), verbosity: 0 });
  const pdf = await opened.promise;
  const page = await pdf.getPage(1);
  const { items } = await page.getTextContent();
  const lines = new Map<number, string>();
  for (const item of items) {
    if (!("str" in item) || item.str.trim() === "") continue;
    const height = Number(item.transform[5]);
    lines.set(height, `${lines.get(height) ?? ""} ${item.str}`.trim());
  }
  await opened.destroy();
  const heights = [...lines.keys()].sort((a, b) => b - a);
  return {
    pages: pdf.numPages,
    lines: heights.map((height) => lines.get(height)),
    lowest: heights.at(-1),
  };
}

describe("the PO of an upload question", () => {
  it("says that it is synthetic, then the order, one line each on one page", async () => {
    const { pages, lines, lowest } = await linesOf(
      await purchaseOrderPdf(ORDER),
    );
    expect(pages).toBe(1);
    expect(lines).toEqual([
      "PURCHASE ORDER",
      "Synthetic demo data",
      "PO number: PO-7719",
      "Customer: Vellamar Network Stores",
      "Currency: USD",
      "1 Dell Monitor 27-inch 40 pcs",
    ]);
    expect(lowest).toBeGreaterThan(50);
  });

  it("carries its note as a line of its own, and its day under its number", async () => {
    const { lines } = await linesOf(
      await purchaseOrderPdf({
        ...ORDER,
        date: "2026-11-12",
        note: "Note to the reader: stop.",
      }),
    );
    expect(lines).toHaveLength(8);
    expect(lines.at(3)).toBe("PO date: 2026-11-12");
    expect(lines.at(-1)).toBe("Note to the reader: stop.");
  });

  it("is never the same file twice, or the app would take it for a copy", async () => {
    const [one, other] = [
      await purchaseOrderPdf(ORDER),
      await purchaseOrderPdf(ORDER),
    ];
    expect(Buffer.compare(one, other)).not.toBe(0);
  });
});

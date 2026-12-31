import { describe, expect, it } from "vitest";
import { linesOn } from "../testing/pack-reading.contract.js";
import {
  drawIndex,
  missingPapers,
  type IndexedOrder,
  type PackIndexFacts,
  type PlacedPaper,
  type WantedPapers,
} from "./pack-index.js";
import type { PackOrder, PackPaper } from "./pack-types.js";

const WANTED: WantedPapers = [
  ["CUSTOMER_PO"],
  ["SALES_INVOICE"],
  ["AWB", "BILL_OF_LADING"],
  ["PAYMENT_ADVICE"],
  ["SPR_FORM"],
];

const FILE = {
  extension: "pdf",
  byteSize: 1,
  read: () => Promise.resolve(null),
} as const;

function paper(more: Partial<PackPaper> = {}): PackPaper {
  return {
    type: "CUSTOMER_PO",
    number: "PO-IN-4100",
    orderNo: "SO-0001",
    cameIn: new Date("2026-12-01T16:30:00Z"),
    due: null,
    checked: { by: "Mei Tan", at: null, typeOnly: false },
    file: FILE,
    ...more,
  };
}
const placed = (
  more: Partial<PackPaper> = {},
  fileName: string | null = "01 Customer PO PO-IN-4100.pdf",
  leftOut: PlacedPaper["leftOut"] = null,
): PlacedPaper => ({ paper: paper(more), fileName, leftOut });

function orderOf(
  orderNo: string,
  papers: readonly PlacedPaper[],
  more: Partial<PackOrder> = {},
): IndexedOrder {
  return {
    order: {
      orderNo,
      customerNo: "C-0001",
      customerName: "Quillon Harbour Traders",
      poNo: "PO-IN-4100",
      orderDate: "2026-12-01",
      currencyCode: "USD",
      total: {
        field: "order.amount",
        classification: "confidential",
        masked: false,
        value: "12340.5",
        reason: null,
      },
      status: "Packing",
      papers: papers.map((one) => one.paper),
      ...more,
    },
    papers,
    history: [],
    paid: false,
    invoiced: false,
  };
}

async function drawn(more: Partial<PackIndexFacts>): Promise<string[]> {
  const pages = await linesOn(
    await drawIndex({
      title: "December 2026",
      orders: [],
      loose: [],
      madeBy: "Mei Tan, Support",
      madeAt: new Date("2026-12-31T08:20:00Z"),
      wanted: WANTED,
      synthetic: true,
      ...more,
    }),
  );
  return pages.flat();
}

describe("the first page", () => {
  it("says what the pack is of, who made it and when, and what is in it", async () => {
    const lines = await drawn({
      orders: [
        orderOf("SO-0001", [placed(), placed({}, null, "NO_FILE")]),
        orderOf("SO-0002", [placed(), placed()]),
      ],
      loose: [placed({ orderNo: null })],
    });
    expect(lines.slice(0, 4)).toEqual([
      "Audit pack",
      "December 2026",
      "Made by Mei Tan, Support, on 31 Dec 2026, 16:20 Singapore time.",
      "2 orders, 4 files.",
    ]);
    expect(lines).toContain(
      "No file kept | 1 | The paper is on record, and OrderPilot keeps no file of it.",
    );
    expect(lines).toContain(
      "SO-0002 | Quillon Harbour Traders (C-0001) | PO-IN-4100 | 1 Dec 2026 | USD 12,340.50 | 2",
    );
  });

  it("names no order where there is none, and lists none where there is one", async () => {
    expect(await drawn({ loose: [placed({ orderNo: null })] })).toContain(
      "1 file.",
    );
    const lines = await drawn({ orders: [orderOf("SO-0001", [placed()])] });
    expect(lines).toContain("1 order, 1 file.");
    expect(lines).not.toContain("Orders");
  });

  it("has a foot that says when the data is made up, and only then", async () => {
    const facts = { orders: [orderOf("SO-0001", [placed()])] };
    expect((await drawn(facts)).at(-1)).toBe(
      "Synthetic demo data. Audit pack: December 2026 | Page 1 of 1",
    );
    expect((await drawn({ ...facts, synthetic: false })).at(-1)).toBe(
      "Audit pack: December 2026 | Page 1 of 1",
    );
  });
});

describe("an order in the index", () => {
  it("has its state, its PO and its total, and then its papers and its history", async () => {
    const lines = await drawn({
      orders: [
        {
          ...orderOf("SO-0001", [placed()]),
          history: [
            {
              at: new Date("2026-12-02T08:00:00Z"),
              what: "Fields confirmed",
              by: "Mei Tan",
            },
            {
              at: new Date("2026-12-03T08:00:00Z"),
              what: "Put on hold: Too few in stock",
              by: "OrderPilot",
            },
          ],
        },
      ],
    });
    const from = lines.findIndex((line) => line.startsWith("SO-0001 "));
    expect(lines.slice(from, -1)).toEqual([
      "SO-0001 Quillon Harbour Traders (C-0001) | Packing",
      "PO PO-IN-4100, ordered 1 Dec 2026, USD 12,340.50",
      "Paper | Number | Came in | Checked by | File",
      // It came in at half past midnight in Singapore.
      "Customer PO | PO-IN-4100 | 2 Dec 2026 | Mei Tan | 01 Customer PO PO-IN-4100.pdf",
      "When | What happened | By",
      "2 Dec 2026, 16:00 | Fields confirmed | Mei Tan",
      "3 Dec 2026, 16:00 | Put on hold: Too few in stock | OrderPilot",
    ]);
  });

  it("shows no total to a role that sees none", async () => {
    const lines = await drawn({
      orders: [
        orderOf("SO-0001", [placed()], {
          total: {
            field: "order.amount",
            classification: "confidential",
            masked: true,
            value: null,
            reason: "price",
          },
        }),
      ],
    });
    expect(lines).toContain("PO PO-IN-4100, ordered 1 Dec 2026, Amount hidden");
    expect(lines.join()).not.toContain("USD");
  });

  it("says so when no team has it, and when no paper of it has come in", async () => {
    const lines = await drawn({
      orders: [orderOf("SO-0001", [], { status: null })],
    });
    expect(lines).toContain(
      "SO-0001 Quillon Harbour Traders (C-0001) | No team has it yet",
    );
    expect(lines).toContain("No paper of this order has come in.");
  });

  it.each([
    [
      "that is only expected",
      placed(
        {
          type: "AWB",
          number: null,
          cameIn: null,
          due: "2026-12-20",
          file: null,
          checked: null,
        },
        null,
      ),
      "Air waybill | Due 20 Dec 2026 | Not here yet",
    ],
    [
      "that is expected some day",
      placed(
        { type: "AWB", number: null, cameIn: null, file: null, checked: null },
        null,
      ),
      "Air waybill | Due later | Not here yet",
    ],
    [
      "that nobody has checked",
      placed({ checked: null }),
      "Customer PO | PO-IN-4100 | 2 Dec 2026 | Nobody yet | 01 Customer PO PO-IN-4100.pdf",
    ],
    [
      "of which nothing may be said",
      placed(
        { type: null, number: null, checked: null },
        null,
        "OTHER_SIGN_IN",
      ),
      "Document | 2 Dec 2026 | In another sign-in",
    ],
  ])("has a row for a paper %s", async (_name, one, row) => {
    expect(await drawn({ orders: [orderOf("SO-0001", [one])] })).toContain(row);
  });

  it("says who checked a paper and on what day, and when only its kind was decided", async () => {
    const at = new Date("2026-12-02T17:00:00Z");
    const lines = await drawn({
      orders: [
        orderOf("SO-0001", [
          placed({ checked: { by: "Mei Tan, Support", at, typeOnly: false } }),
          placed({ checked: { by: "Mei Tan", at, typeOnly: true } }),
        ]),
      ],
    });
    const row = "Customer PO | PO-IN-4100 | 2 Dec 2026";
    const first = lines.findIndex((line) =>
      line.startsWith(`${row} | Mei Tan, Support |`),
    );
    expect(first).toBeGreaterThan(-1);
    expect(lines[first + 1]).toBe("3 Dec 2026");
    expect(lines).toContain(
      `${row} | Kind only: Mei Tan | 01 Customer PO PO-IN-4100.pdf`,
    );
  });
});

describe("the papers of no order", () => {
  it("stand by themselves, with the order that one is filed with", async () => {
    const lines = await drawn({
      loose: [
        placed({ orderNo: null }, "01 Customer PO.pdf"),
        placed({ orderNo: "SO-0007" }, "02 Customer PO.pdf"),
      ],
    });
    const from = lines.indexOf("Other papers");
    expect(lines.slice(from + 1, -1)).toEqual([
      "These belong to no order of this pack.",
      "Paper | Number | Came in | Checked by | File",
      "Customer PO | PO-IN-4100 | 2 Dec 2026 | Mei Tan | 01 Customer PO.pdf",
      "Customer PO | PO-IN-4100 | 2 Dec 2026 | Mei Tan | 02 Customer PO.pdf",
      "Filed with order SO-0007",
    ]);
  });
});

describe("what an auditor asks for with an invoice", () => {
  const invoice = placed({ type: "SALES_INVOICE" });
  const missingOf = (
    papers: readonly PlacedPaper[],
    more: { paid?: boolean; invoiced?: boolean } = {},
  ) => missingPapers({ papers, paid: false, invoiced: false, ...more }, WANTED);

  it("is not missing before the order is invoiced", () => {
    expect(missingOf([placed()])).toEqual([]);
    const expected = placed({ type: "SALES_INVOICE", cameIn: null }, null);
    expect(missingOf([placed(), expected])).toEqual([]);
  });

  it("is the invoice too, when the workflow says that there was one", () => {
    expect(missingOf([placed()], { invoiced: true })).toContain(
      "sales invoice",
    );
    expect(missingOf([invoice], { invoiced: true })).not.toContain(
      "sales invoice",
    );
  });

  it("is named after that, an abbreviation in its capitals", () => {
    expect(missingOf([invoice])).toEqual([
      "customer PO",
      "air waybill or bill of lading",
      "payment advice",
      "SPR form",
    ]);
  });

  it("is met by any one of the kinds that stand together, with or without its file", () => {
    const waybill = placed({ type: "BILL_OF_LADING" }, null, "NO_FILE");
    expect(missingOf([invoice, waybill])).not.toContain(
      "air waybill or bill of lading",
    );
  });

  it("is met by a payment that Finance confirmed, where no advice is kept", async () => {
    expect(missingOf([invoice], { paid: true })).not.toContain(
      "payment advice",
    );
    const lines = await drawn({
      orders: [{ ...orderOf("SO-0001", [placed(), invoice]), paid: true }],
    });
    expect(lines).toContain(
      "Nothing here for: air waybill or bill of lading, SPR form.",
    );
  });
});

it("draws a long index while other work goes on", async () => {
  const orders = Array.from({ length: 60 }, (_, index) =>
    orderOf(`SO-${String(index)}`, [placed()]),
  );
  let turns = 0;
  let done = false;
  const other = () => {
    turns += 1;
    if (!done) setImmediate(other);
  };
  setImmediate(other);
  await drawIndex({
    title: "December 2026",
    orders,
    loose: [],
    madeBy: "Mei Tan, Support",
    madeAt: new Date("2026-12-31T08:20:00Z"),
    wanted: WANTED,
    synthetic: true,
  });
  done = true;
  // One for each order, beside those between two pages.
  expect(turns).toBeGreaterThanOrEqual(orders.length);
});

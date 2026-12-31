import { PAGE } from "@orderpilot/synthetic-documents";
import { describe, expect, it } from "vitest";
import {
  describedAs,
  linesOn,
  wordsOn,
  type PlacedWords,
} from "../testing/pack-reading.contract.js";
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

const indexOf = (more: Partial<PackIndexFacts>) =>
  drawIndex({
    title: "December 2026",
    orders: [],
    loose: [],
    madeBy: "Mei Tan, Support",
    madeAt: new Date("2026-12-31T08:20:00Z"),
    wanted: WANTED,
    synthetic: true,
    ...more,
  });
const drawn = async (more: Partial<PackIndexFacts>) =>
  (await linesOn(await indexOf(more))).flat();

const PAPER_HEAD = "Paper | Number | Came in | Checked by | File";
const HISTORY_HEAD = "When | What happened | By";

describe("the first page", () => {
  it("says what the pack is of, who made it and when, and what is in it", async () => {
    const lines = await drawn({
      orders: [
        orderOf("SO-0001", [placed(), placed({}, null, "NO_FILE")]),
        orderOf("SO-0002", [placed(), placed()]),
      ],
      loose: [placed({ orderNo: null })],
    });
    const line =
      "Quillon Harbour Traders (C-0001) | PO-IN-4100 | 1 Dec 2026 | USD 12,340.50";
    expect(lines.slice(0, 11)).toEqual([
      "Audit pack",
      "December 2026",
      "Made by Mei Tan, Support, on 31 Dec 2026, 16:20 Singapore time.",
      "2 orders, 4 files.",
      "Without a file | Papers | Why",
      "No file kept | 1 | The paper is on record, and OrderPilot keeps no file of it.",
      "Orders",
      "Order | Customer | PO | Ordered | Total | Files",
      `SO-0001 | ${line} | 1`,
      `SO-0002 | ${line} | 2`,
      "SO-0001 Quillon Harbour Traders (C-0001) | Packing",
    ]);
  });

  it("names no order where there is none, and lists none where there is one", async () => {
    expect(await drawn({ loose: [placed({ orderNo: null })] })).toContain(
      "1 file.",
    );
    const lines = await drawn({ orders: [orderOf("SO-0001", [placed()])] });
    expect(lines).toContain("1 order, 1 file.");
    expect(lines).not.toContain("Orders");
    // Every paper has its file, and nothing has happened to the order.
    expect(lines).not.toContain("Without a file | Papers | Why");
    expect(lines).not.toContain(HISTORY_HEAD);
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

  it("is the first of a file that says the same of itself", async () => {
    const facts = { orders: [orderOf("SO-0001", [placed()])] };
    expect(await describedAs(await indexOf(facts))).toMatchObject({
      Title: "Audit pack: December 2026",
      Subject: "Index of an audit pack, made by Mei Tan, Support",
      Author: "OrderPilot",
      Keywords: "Synthetic demo data",
      CreationDate: "D:20261231082000Z",
    });
    const real = await describedAs(
      await indexOf({ ...facts, synthetic: false }),
    );
    expect(Object.values(real).join()).not.toContain("Synthetic");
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
      PAPER_HEAD,
      // It came in at half past midnight in Singapore.
      "Customer PO | PO-IN-4100 | 2 Dec 2026 | Mei Tan | 01 Customer PO PO-IN-4100.pdf",
      HISTORY_HEAD,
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
    expect(lines).not.toContain(PAPER_HEAD);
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
      PAPER_HEAD,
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

describe("an index of many pages", () => {
  /** Orders of different lengths, so a page ends at another place each time. */
  const orders = Array.from({ length: 40 }, (_, index) => ({
    ...orderOf(
      `SO-${String(1001 + index)}`,
      Array.from({ length: 1 + (index % 7) }, () => placed()),
    ),
    history: Array.from({ length: index % 5 }, () => ({
      at: new Date("2026-12-02T08:00:00Z"),
      what: "Fields confirmed",
      by: "Mei Tan",
    })),
  }));

  it("says at the top of each page what goes on there, and leaves no heading alone at its end", async () => {
    const loose = Array.from({ length: 60 }, () => placed({ orderNo: null }));
    const pages = await linesOn(await indexOf({ orders, loose }));
    expect(pages.length).toBeGreaterThan(8);
    let last = "";
    for (const lines of pages.slice(1)) {
      const [first = ""] = lines;
      const goesOn = first.endsWith(", continued");
      // The list of all the orders names its columns again instead.
      if (last !== "" && goesOn) expect(first).toBe(`${last}, continued`);
      else
        expect(first).toMatch(
          /^(SO-\d+ Quillon|Order \| Customer|Other papers$)/,
        );
      // A page that goes on within a table names its columns again.
      if (goesOn) expect([PAPER_HEAD, HISTORY_HEAD]).toContain(lines[1]);
      expect(lines.at(-2)).not.toMatch(
        /^(SO-\d+ Quillon|PO PO-|Other papers$|These belong|Paper \||When \||Order \|)/,
      );
      for (const line of lines) {
        if (/^SO-\d+ Quillon/.test(line)) last = line.slice(0, 7);
        if (line === "Other papers") last = line;
      }
    }
    expect(last).toBe("Other papers");
  });

  it("is drawn while other work goes on", async () => {
    let turns = 0;
    let done = false;
    const other = () => {
      turns += 1;
      if (!done) setImmediate(other);
    };
    setImmediate(other);
    const drawnIn: number[] = [];
    await indexOf({
      orders: orders.map((order) => ({
        ...order,
        // Only the order's own part of the index asks for it.
        get history() {
          drawnIn.push(turns);
          return order.history;
        },
      })),
    });
    done = true;
    expect(new Set(drawnIn).size).toBe(orders.length);
  });
});

describe("words that are longer than their place", () => {
  /** What a letter takes above the line it stands on, and below it. */
  const [ABOVE, BELOW] = [0.72, 0.22];
  const over = (a: PlacedWords, b: PlacedWords) =>
    a.x + a.width > b.x + 0.1 &&
    b.x + b.width > a.x + 0.1 &&
    a.y + a.size * ABOVE > b.y - b.size * BELOW &&
    b.y + b.size * ABOVE > a.y - a.size * BELOW;

  it("run neither into others nor off the page", async () => {
    const name =
      "Sri Lakshmi Venkateshwara Computer Peripherals and Office Automation Pvt Ltd";
    const poNo = "PO/2026-27/HEADOFFICE/PERIPHERALS/000123456789";
    const by = "Thirunavukkarasu Balasubramaniam-Wickramasinghe, Support";
    const at = new Date("2026-12-02T08:00:00Z");
    const papers = [
      placed(
        { number: poNo, checked: { by, at, typeOnly: true } },
        `01 Customer PO ${poNo}.pdf`,
      ),
      placed({ type: "BILL_OF_LADING", number: poNo }, null, "BANK_DETAILS"),
    ];
    const long: IndexedOrder = {
      ...orderOf("SO-20261202-0001", papers, {
        customerName: name,
        poNo,
        status: "Waiting for shipping documents",
        total: {
          field: "order.amount",
          classification: "confidential",
          masked: false,
          value: "123456789012.5",
          reason: null,
        },
      }),
      invoiced: true,
      history: [
        {
          at,
          what: `Put on hold: ${"Quantity differs from the PO. ".repeat(9)}`,
          by,
        },
        { at, what: "Fields confirmed", by },
      ],
    };
    const pages = await wordsOn(
      await indexOf({
        title: `${name} (C-0001)`,
        madeBy: by,
        orders: [long, long],
        loose: [placed({ ...papers[0]?.paper }, `02 ${poNo}.pdf`)],
      }),
    );
    for (const [number, page] of pages.entries()) {
      expect(page.length, String(number)).toBeGreaterThan(20);
      for (const [index, one] of page.entries()) {
        expect(one.x, one.words).toBeGreaterThan(43);
        expect(one.x + one.width, one.words).toBeLessThan(PAGE.width - 43);
        expect(one.y, one.words).toBeGreaterThan(27);
        const under = page.slice(index + 1).filter((other) => over(one, other));
        expect(
          under.map(({ words }) => words),
          one.words,
        ).toEqual([]);
      }
    }
  });
});

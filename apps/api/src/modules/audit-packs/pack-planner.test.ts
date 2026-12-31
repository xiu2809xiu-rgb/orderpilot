import type { Role } from "@orderpilot/shared";
import { createSyntheticDataset } from "@orderpilot/synthetic-data";
import { describe, expect, it, vi } from "vitest";
import { ConflictError, NotFoundError } from "../../common/domain-error.js";
import type { PackDocument } from "../documents/document-pack.service.js";
import type { OrderFacts } from "../orders/domain/order-facts.js";
import type { PackPaper, PackPlan } from "./domain/pack-types.js";
import { actor, plannerOf } from "./testing/pack-kit.contract.js";

const dataset = createSyntheticDataset();
const [sample] = dataset.orders;
if (!sample) throw new Error("The set has orders");

/** An order that somebody entered here. */
function entered(more: Partial<OrderFacts> = {}): OrderFacts {
  return {
    orderNo: "SO-20261102-0001",
    source: "stored",
    captureState: "submitted",
    customerNo: "C-0001",
    customerName: null,
    externalDocumentNo: "4100",
    orderDate: "2026-11-02",
    shipmentDate: null,
    currencyCode: "USD",
    prepaymentPercent: "0",
    navisionNo: null,
    version: 1,
    poVersionNo: null,
    workflowStatus: null,
    total: "10.00",
    lines: [],
    stockShortfall: null,
    overdue: null,
    ...more,
  };
}

function stored(more: Partial<PackDocument> = {}): PackDocument {
  return {
    id: "018f0000-0000-7000-8000-0000000000aa",
    orderNo: "SO-20261102-0001",
    cameIn: new Date("2026-11-02T03:00:00Z"),
    type: "CUSTOMER_PO",
    number: "4100",
    checked: null,
    file: {
      kind: "jpeg",
      byteSize: 7,
      objectKey: "documents/a.jpg",
      sha256: "ab",
    },
    ...more,
  };
}

const plan = (
  scope: PackPlan["scope"],
  options: Parameters<typeof plannerOf>[0] = {},
  role: Role = "SUPPORT",
) => plannerOf({ dataset, ...options }).plan(actor(role), scope, "trace");
const whyOf = ({ file }: PackPaper) =>
  file === null ? "expected" : "read" in file ? "file" : file.leftOut;

describe("the pack of a sample order", () => {
  it("has every paper of it, the oldest first and what is still expected last", async () => {
    // An order whose waybill is awaited has both.
    const order = dataset.orders.find(
      ({ documents }) =>
        documents.some(({ status }) => status === "expected") &&
        documents.filter(({ receivedAt }) => receivedAt !== null).length > 1,
    );
    if (!order) throw new Error("The set has one");
    const { title, orders, loose } = await plan({
      kind: "order",
      value: order.header.no,
    });
    expect(title).toBe(`Order ${order.header.no}`);
    expect(loose).toEqual([]);
    expect(orders).toHaveLength(1);
    const papers = orders[0]?.papers ?? [];
    expect(papers).toHaveLength(order.documents.length);
    const came = papers.flatMap(({ cameIn }) => (cameIn ? [cameIn] : []));
    expect(came).toEqual(came.toSorted((a, b) => a.getTime() - b.getTime()));
    expect(papers.map(({ cameIn }) => cameIn === null)).toEqual(
      papers.map((_, index) => index >= came.length),
    );
    const awaited = papers.at(-1);
    expect(awaited?.file).toBeNull();
    expect(awaited?.due).not.toBeNull();
  });

  it("has them in the order they came, and then those that are due soonest", async () => {
    const [document] = sample.documents;
    if (!document) throw new Error("It has its PO");
    const came = (day: string) => ({
      ...document,
      number: day,
      receivedAt: `${day}T02:00:00.000Z`,
    });
    const expected = (dueDate: string | null) => ({
      ...document,
      number: `due ${dueDate ?? "later"}`,
      receivedAt: null,
      dueDate,
    });
    const documents = [
      expected(null),
      expected("2026-11-20"),
      came("2026-10-09"),
      expected("2026-11-12"),
      came("2026-10-02"),
    ];
    const orders = [{ ...sample, documents }, ...dataset.orders.slice(1)];
    const made = await plan(
      { kind: "order", value: sample.header.no },
      { dataset: { ...dataset, orders } },
    );
    expect(made.orders[0]?.papers.map(({ number }) => number)).toEqual([
      "2026-10-02",
      "2026-10-09",
      "due 2026-11-12",
      "due 2026-11-20",
      "due later",
    ]);
  });

  it("says of each paper what is on record, and who has confirmed it", async () => {
    const order = dataset.orders.find(({ documents }) =>
      [true, false].every((yes) =>
        documents.some(({ confirmedBy }) => (confirmedBy === null) === yes),
      ),
    );
    if (!order) throw new Error("The set has one");
    const { orders } = await plan({ kind: "order", value: order.header.no });
    const said = orders[0]?.papers.map((paper) => ({
      type: paper.type,
      number: paper.number,
      orderNo: paper.orderNo,
      due: paper.due,
      checked: paper.checked,
    }));
    const kept = order.documents.map((paper) => ({
      type: paper.type,
      number: paper.number,
      orderNo: order.header.no,
      due: paper.dueDate,
      checked:
        paper.confirmedBy === null
          ? null
          : { by: paper.confirmedBy, at: null, typeOnly: false },
    }));
    expect(said).toHaveLength(kept.length);
    expect(said).toEqual(expect.arrayContaining(kept));
  });

  it("draws the four kinds it can, and says of the others that no file is kept", async () => {
    const { orders } = await plan({ kind: "month", value: "2026-10" });
    const papers = orders.flatMap((order) => order.papers);
    const drawn = [
      "CUSTOMER_PO",
      "PROFORMA_INVOICE",
      "PACKING_LIST",
      "SALES_INVOICE",
    ];
    for (const paper of papers.filter(({ cameIn }) => cameIn !== null)) {
      expect(whyOf(paper), paper.type ?? "").toBe(
        drawn.includes(paper.type ?? "") ? "file" : "NO_FILE",
      );
    }
    expect(new Set(papers.map(whyOf))).toEqual(
      new Set(["file", "NO_FILE", "expected"]),
    );
  });

  it("holds nothing that prints a price for a role that sees none, and says so", async () => {
    const { orders } = await plan(
      { kind: "month", value: "2026-10" },
      {},
      "WAREHOUSE",
    );
    const papers = orders
      .flatMap((order) => order.papers)
      .filter(({ cameIn }) => cameIn !== null);
    const why = Map.groupBy(papers, ({ type }) => type);
    for (const type of [
      "CUSTOMER_PO",
      "PROFORMA_INVOICE",
      "SALES_INVOICE",
    ] as const) {
      expect(new Set(why.get(type)?.map(whyOf)), type).toEqual(
        new Set(["PRICES"]),
      );
    }
    expect(new Set(why.get("PACKING_LIST")?.map(whyOf))).toEqual(
      new Set(["file"]),
    );
    expect(
      orders.every(({ total }) => total.masked && total.value === null),
    ).toBe(true);
  });

  it("stands where the workflow has it, once somebody has moved it on", async () => {
    const { no } = sample.header;
    const moved = await plan(
      { kind: "order", value: no },
      { standings: new Map([[no, { label: "Packing" } as never]]) },
    );
    expect(moved.orders[0]?.status).toBe("Packing");
    const planted = await plan({ kind: "order", value: no });
    expect(planted.orders[0]?.status).toMatch(/^[A-Z]/);
  });
});

describe("the pack of an order entered here", () => {
  it("has the papers it was made from, each read when its turn comes", async () => {
    const read = vi.fn(() => Promise.resolve(new Uint8Array(7)));
    const document = stored();
    const { orders } = await plan(
      { kind: "order", value: "SO-20261102-0001" },
      {
        stored: [entered()],
        documents: { ofOrders: () => Promise.resolve([document]), read },
      },
    );
    const [order] = orders;
    // The order holds a number and no name: master data has it.
    expect(order?.customerName).toBe("Quillon Harbour Traders");
    expect(order?.status).toBeNull();
    const file = order?.papers[0]?.file;
    if (!file || !("read" in file)) throw new Error("It has its file");
    expect(file).toMatchObject({ extension: "jpg", byteSize: 7 });
    expect(read).not.toHaveBeenCalled();
    expect(await file.read()).toHaveLength(7);
    expect(read).toHaveBeenCalledWith(
      { id: document.id, file: document.file },
      "trace",
    );
  });

  it.each(["draft", "void"] as const)("is refused for a %s", async (state) => {
    const refused = plan(
      { kind: "order", value: "SO-20261102-0001" },
      { stored: [entered({ captureState: state })] },
    );
    await expect(refused).rejects.toBeInstanceOf(ConflictError);
    await expect(refused).rejects.toMatchObject({
      details: [{ path: "value", message: "order_not_submitted" }],
    });
  });
});

describe("the pack of a customer", () => {
  it("has its orders, the oldest first, and asks for its papers that hang on none of them", async () => {
    const loose = vi.fn(() => Promise.resolve([stored({ orderNo: null })]));
    const later = entered({
      orderNo: "SO-20261103-0001",
      orderDate: "2026-11-03",
    });
    const made = await plan(
      { kind: "customer", value: "C-0001" },
      {
        stored: [
          later,
          entered({ orderNo: "SO-20261102-0009" }),
          entered(),
          entered({ orderNo: "SO-20261102-0002", captureState: "draft" }),
          entered({ orderNo: "SO-20261102-0003", customerNo: "C-0002" }),
        ],
        documents: { loose },
      },
    );
    const mine = dataset.orders
      .filter(({ header }) => header.sellToCustomerNo === "C-0001")
      .map(({ header }) => header.no);
    const orderNos = made.orders.map(({ orderNo }) => orderNo);
    // Two of one day stand by their numbers.
    const here = ["SO-20261102-0001", "SO-20261102-0009", "SO-20261103-0001"];
    expect(new Set(orderNos)).toEqual(new Set([...mine, ...here]));
    expect(orderNos.filter((one) => here.includes(one))).toEqual(here);
    const days = made.orders.map(({ orderDate }) => orderDate);
    expect(days).toEqual(days.toSorted());
    expect(made.title).toBe("Quillon Harbour Traders (C-0001)");
    expect(made.loose).toHaveLength(1);
    expect(loose).toHaveBeenCalledTimes(1);
    const [, where, without] = loose.mock.calls[0] as unknown as [
      unknown,
      unknown,
      readonly string[],
    ];
    expect(where).toEqual({ customerNo: "C-0001" });
    expect(new Set(without)).toEqual(new Set(orderNos));
  });
});

describe("the pack of a vendor", () => {
  it("has the papers that a person said are its own, and no order", async () => {
    const loose = vi.fn(() => Promise.resolve([stored()]));
    const made = await plan(
      { kind: "vendor", value: "V-0003" },
      { documents: { loose } },
    );
    expect(made.title).toBe("Quenby Origin Works (V-0003)");
    expect(made.orders).toEqual([]);
    expect(made.loose).toHaveLength(1);
    expect(loose).toHaveBeenCalledWith(
      expect.anything(),
      { vendorNo: "V-0003" },
      [],
    );
  });
});

describe("the pack of a month", () => {
  const month = { kind: "month", value: "2026-10" } as const;

  it("has the orders placed in it, and those that a paper came in for", async () => {
    const { orders } = await plan(month);
    const begin = new Date("2026-09-30T16:00:00Z");
    const end = new Date("2026-10-31T16:00:00Z");
    const wanted = dataset.orders.filter(
      ({ header, documents }) =>
        header.orderDate.startsWith("2026-10") ||
        documents.some(
          ({ receivedAt }) =>
            receivedAt !== null &&
            new Date(receivedAt) >= begin &&
            new Date(receivedAt) < end,
        ),
    );
    expect(wanted.length).toBeGreaterThan(0);
    expect(wanted.length).toBeLessThan(dataset.orders.length);
    expect(new Set(orders.map(({ orderNo }) => orderNo))).toEqual(
      new Set(wanted.map(({ header }) => header.no)),
    );
    // With all its papers, also those of another month.
    expect(
      orders.some(({ papers }) =>
        papers.some(({ cameIn }) => cameIn !== null && cameIn >= end),
      ),
    ).toBe(true);
  });

  it("has an order of another month when one of its stored papers came in then", async () => {
    const ordersWithPapers = vi.fn(() => Promise.resolve(["SO-20260102-0001"]));
    const older = entered({
      orderNo: "SO-20260102-0001",
      orderDate: "2026-01-02",
    });
    const silent = entered({
      orderNo: "SO-20260102-0002",
      orderDate: "2026-01-02",
    });
    const { orders, title } = await plan(month, {
      stored: [older, silent],
      documents: { ordersWithPapers },
    });
    const orderNos = orders.map(({ orderNo }) => orderNo);
    expect(title).toBe("October 2026");
    expect(orderNos[0]).toBe("SO-20260102-0001");
    expect(orderNos).not.toContain("SO-20260102-0002");
    expect(ordersWithPapers).toHaveBeenCalledWith({
      from: new Date("2026-09-30T16:00:00Z"),
      to: new Date("2026-10-31T16:00:00Z"),
    });
  });

  it("has an order that was placed in it when no paper of it has come in", async () => {
    const orderNo = "SO-20261015-0001";
    const silent = entered({ orderNo, orderDate: "2026-10-15" });
    const { orders } = await plan(month, { stored: [silent] });
    expect(orders.find((order) => order.orderNo === orderNo)?.papers).toEqual(
      [],
    );
  });

  it("is empty for a month in which nothing was", async () => {
    const made = await plan({ kind: "month", value: "2020-01" });
    expect(made.orders).toEqual([]);
    expect(made.loose).toEqual([]);
  });
});

it.each([
  { kind: "order", value: "SO-9999" },
  { kind: "customer", value: "C-9999" },
  { kind: "vendor", value: "V-9999" },
] as const)("nobody has $value: not found", async (scope) => {
  await expect(plan(scope)).rejects.toBeInstanceOf(NotFoundError);
});

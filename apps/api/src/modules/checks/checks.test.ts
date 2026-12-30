import {
  SAMPLE_SCREEN_STATES,
  createSyntheticDataset,
} from "@orderpilot/synthetic-data";
import {
  checkResultSchema,
  compareDecimal,
  exceptionSchema,
  orderTimelineSchema,
  trackerOrderSchema,
  type ExceptionQuery,
  type TrackerQuery,
  type UnmaskedCheckException,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { SAMPLE_STEPS } from "./domain/mock-status.js";
import { NotFoundError } from "../../common/domain-error.js";
import { ExceptionsService } from "./exceptions.service.js";
import { MockChecksRepository } from "./mock-checks.repository.js";
import { MockOrderStatusReader } from "./mock-order-status-reader.js";
import { TrackerService, type TrackerPage } from "./tracker.service.js";

const dataset = createSyntheticDataset();
const repo = new MockChecksRepository(() => dataset);
const reader = new MockOrderStatusReader(() => dataset);
const service = new TrackerService(repo, reader);
/**
 * Most tests here are about paging, filters and steps, not masking, so they
 * read the list as a role that may see prices. The values have their own
 * tests below, which name who asks.
 */
const tracker = {
  list: (query: TrackerQuery) => service.list(query, "MANAGEMENT"),
  timeline: (orderNo: string) => service.timeline(orderNo),
};
const queue = new ExceptionsService(repo);
/** As for the tracker: a role that may see prices, unless a test names who asks. */
const exceptions = {
  list: (query: ExceptionQuery) => queue.list(query, "MANAGEMENT"),
};

function firstOrder() {
  const order = dataset.orders[0];
  if (!order) throw new Error("The dataset has no orders");
  return order;
}

describe("the tracker over mock data", () => {
  it("pages on the server and reports the total", async () => {
    const first = await tracker.list({ page: 1, pageSize: 3 });
    const second = await tracker.list({ page: 2, pageSize: 3 });
    expect(first.items).toHaveLength(3);
    expect(first.total).toBe(dataset.orders.length);
    expect(second.items[0]?.orderNo).not.toBe(first.items[0]?.orderNo);
    for (const row of first.items) trackerOrderSchema.parse(row);
  });

  it("searches by order number", async () => {
    const some = firstOrder();
    const byNo = await tracker.list({
      page: 1,
      pageSize: 25,
      search: some.header.no.toLowerCase(),
    });
    expect(byNo.items.map((o) => o.orderNo)).toContain(some.header.no);
    const none = await tracker.list({
      page: 1,
      pageSize: 25,
      search: "no-such-order",
    });
    expect(none.total).toBe(0);
  });

  it("sorts in both directions", async () => {
    const query = { page: 1, pageSize: 200, sort: "orderNo" as const };
    const asc = await tracker.list({ ...query, direction: "asc" });
    const desc = await tracker.list({ ...query, direction: "desc" });
    expect(asc.items.map((o) => o.orderNo)).toEqual(
      desc.items.map((o) => o.orderNo).reverse(),
    );
  });

  it("filters overdue orders", async () => {
    const overdue = await tracker.list({
      page: 1,
      pageSize: 25,
      overdue: "true",
    });
    expect(overdue.total).toBeGreaterThan(0);
    expect(overdue.items.every((o) => o.overdue.overdue)).toBe(true);
  });

  it("filters to orders with at least one open exception", async () => {
    const flagged = await tracker.list({
      page: 1,
      pageSize: 200,
      exceptionsOnly: "true",
    });
    expect(flagged.total).toBeGreaterThan(0);
    expect(flagged.items.every((o) => o.openExceptions > 0)).toBe(true);
    const clean = await tracker.list({
      page: 1,
      pageSize: 200,
      exceptionsOnly: "false",
    });
    expect(clean.items.every((o) => o.openExceptions === 0)).toBe(true);
    const all = await tracker.list({ page: 1, pageSize: 200 });
    expect(flagged.total + clean.total).toBe(all.total);
  });

  it("builds a timeline that parses against the contract", async () => {
    for (const order of dataset.orders) {
      const timeline = await tracker.timeline(order.header.no);
      orderTimelineSchema.parse(timeline);
      expect(timeline.steps.filter((s) => s.current)).toHaveLength(1);
      for (const check of timeline.checks) {
        checkResultSchema.parse(check);
        expect(check.ruleId.startsWith("mock.")).toBe(true);
      }
    }
  });

  it("says what a step changed, in our own words", async () => {
    const readyRank = SAMPLE_SCREEN_STATES.indexOf("sample-ready-to-pick");
    const paid = dataset.orders.find(
      (o) =>
        Number(o.header.prepaymentPercent) === 100 &&
        SAMPLE_SCREEN_STATES.indexOf(o.sampleScreenState) >= readyRank,
    );
    if (!paid) throw new Error("No fully prepaid order past the payment");
    const timeline = await tracker.timeline(paid.header.no);
    expect(timeline.steps.map((s) => s.effect).join(" ")).toContain(
      "Payment confirmed: packing released",
    );
  });

  it("calls a part payment a deposit or prepayment, so it agrees with the balance still to confirm", async () => {
    const partPaid = dataset.orders.filter((o) => {
      const percent = Number(o.header.prepaymentPercent);
      return percent > 0 && percent < 100;
    });
    const readyRank = SAMPLE_SCREEN_STATES.indexOf("sample-ready-to-pick");
    const released = partPaid.filter(
      (o) => SAMPLE_SCREEN_STATES.indexOf(o.sampleScreenState) >= readyRank,
    );
    expect(released.length).toBeGreaterThan(0);
    let seen = 0;
    for (const order of released) {
      const { steps } = await tracker.timeline(order.header.no);
      const titles = steps.map((s) => s.title);
      expect(titles).not.toContain("Payment confirmed");
      if (
        titles.some((title) => /^(Deposit|Prepayment) confirmed$/.test(title))
      ) {
        seen += 1;
      }
    }
    expect(seen).toBeGreaterThan(0);
  });

  it("answers an unknown order with not found", async () => {
    await expect(tracker.timeline("SO-NOPE")).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });
});

describe("the tracker over the bigger set", () => {
  it("lists late orders first, then the newest, and pages through all 120", async () => {
    const first = await tracker.list({ page: 1, pageSize: 50 });
    expect(first.items[0]?.overdue.overdue).toBe(true);
    const days = first.items.map((o) => o.overdue.daysOverdue);
    expect(days).toEqual([...days].sort((a, b) => b - a));
    const seen = new Set<string>();
    for (let page = 1; page <= 3; page++) {
      const rows = await tracker.list({ page, pageSize: 50 });
      for (const row of rows.items) seen.add(row.orderNo);
    }
    expect(seen.size).toBe(120);
    expect(first.total).toBe(120);
  });

  it("filters by status and by owner, and a count equals the list it opens", async () => {
    for (const state of SAMPLE_SCREEN_STATES) {
      const expected = dataset.orders.filter(
        (o) => o.sampleScreenState === state,
      ).length;
      const page = await tracker.list({ page: 1, pageSize: 5, status: state });
      expect(page.total, state).toBe(expected);
      expect(page.items.every((o) => o.status.code === state)).toBe(true);
    }
    const warehouse = await tracker.list({
      page: 1,
      pageSize: 200,
      ownerRole: "WAREHOUSE",
    });
    expect(warehouse.total).toBeGreaterThan(0);
    expect(warehouse.items.every((o) => o.ownerRole === "WAREHOUSE")).toBe(
      true,
    );
  });

  it("flags late orders from the dataset's own due dates, and counts open exceptions per order", async () => {
    const late = await tracker.list({
      page: 1,
      pageSize: 200,
      overdue: "true",
    });
    const expected = dataset.orders.filter(
      (o) => o.step.dueOn !== null && o.step.dueOn < dataset.asOf,
    ).length;
    expect(late.total).toBe(expected);
    const withExceptions = (
      await tracker.list({ page: 1, pageSize: 200 })
    ).items
      .filter((o) => o.openExceptions > 0)
      .reduce((sum, o) => sum + o.openExceptions, 0);
    expect(withExceptions).toBe(
      dataset.exceptions.filter((e) => e.state === "OPEN").length,
    );
  });

  it("keeps the sample steps in the order of the sample states", () => {
    expect(SAMPLE_STEPS.map((entry) => entry.state)).toEqual([
      ...SAMPLE_SCREEN_STATES,
    ]);
  });
});

describe("the tracker's order values, by who asks (#291)", () => {
  const ALL = { page: 1, pageSize: 200 } as const;
  const orderNos = (page: TrackerPage) => page.items.map((row) => row.orderNo);

  it("masks every row's value for a role without prices", async () => {
    const page = await service.list(ALL, "WAREHOUSE");
    expect(page.total).toBe(120);
    for (const row of page.items) {
      expect(row.amount?.masked, row.orderNo).toBe(true);
      expect(row.amount?.value, row.orderNo).toBeNull();
    }
  });

  it("sorts by value for a role that may see it", async () => {
    for (const direction of ["asc", "desc"] as const) {
      const sign = direction === "asc" ? 1 : -1;
      const page = await service.list(
        { ...ALL, sort: "amount", direction },
        "SUPPORT",
      );
      const values = page.items.map((row) => row.amount?.value ?? "");
      expect(values, direction).toEqual(
        [...values].sort((a, b) => sign * compareDecimal(a, b)),
      );
    }
  });

  it("answers a sort by value from a role that cannot see it exactly as no sort, as the Orders list does", async () => {
    const plain = orderNos(await service.list(ALL, "WAREHOUSE"));
    const ranked = await service.list({ ...ALL, sort: "amount" }, "SUPPORT");
    expect(orderNos(ranked)).not.toEqual(plain);
    const asked = [
      {},
      { direction: "asc" as const },
      { direction: "desc" as const },
    ];
    for (const direction of asked) {
      const sorted = await service.list(
        { ...ALL, sort: "amount", ...direction },
        "WAREHOUSE",
      );
      expect(orderNos(sorted), JSON.stringify(direction)).toEqual(plain);
    }
  });
});

describe("matching on Navision numbers", () => {
  it("matches the customer by its number", async () => {
    const order = firstOrder();
    const { matches } = await tracker.timeline(order.header.no);
    const customer = matches.find((m) => m.kind === "customer");
    expect(customer?.matchedNo).toBe(order.header.sellToCustomerNo);
    expect(customer?.printedNo).toBe(order.header.sellToCustomerNo);
  });
});

describe("the exceptions queue over mock data", () => {
  it("lists contract-valid rows, newest first, a page at a time", () => {
    const page = exceptions.list({ page: 1, pageSize: 1 });
    expect(page.items).toHaveLength(1);
    expect(page.total).toBeGreaterThanOrEqual(2);
    exceptionSchema.parse(page.items[0]);
    const times = exceptions
      .list({ page: 1, pageSize: 50 })
      .items.map((e) => e.openedAt);
    expect(times).toEqual([...times].sort().reverse());
  });

  it("holds samples only today, so there is no stored exception to count (#703)", () => {
    const all = exceptions.list({ page: 1, pageSize: 200 });
    expect(all.total).toBeGreaterThan(0);
    expect(all.samples).toBe(all.total);
    const stored = exceptions.list({
      page: 1,
      pageSize: 200,
      source: "stored",
    });
    expect(stored).toMatchObject({ items: [], total: 0, samples: all.total });
  });

  it("counts an exception on a stored order as soon as the repository holds one", () => {
    const [sample] = repo.exceptions();
    if (!sample) throw new Error("The dataset has no exceptions");
    const real: UnmaskedCheckException = {
      ...sample,
      id: "stored-1",
      orderNo: "SO-20261227-0001",
      state: "OPEN",
    };
    const queue = new ExceptionsService({
      exceptions: () => [...repo.exceptions(), real],
    } as unknown as MockChecksRepository);
    const stored = queue.list(
      { page: 1, pageSize: 25, source: "stored" },
      "MANAGEMENT",
    );
    expect(stored.items.map((e) => e.id)).toEqual(["stored-1"]);
    expect(stored.total).toBe(1);
    const samples = queue.list(
      { page: 1, pageSize: 25, source: "sample" },
      "MANAGEMENT",
    );
    expect(samples.total).toBe(samples.samples);
    expect(samples.items.map((e) => e.id)).not.toContain("stored-1");
    const search = queue.list(
      { page: 1, pageSize: 25, search: "SO-20261227-0001" },
      "MANAGEMENT",
    );
    expect(search).toMatchObject({ total: 1, samples: 0 });
  });
});

describe("the exceptions queue over the bigger set", () => {
  it("lists the open ones by default and the resolved ones on request", () => {
    const open = exceptions.list({ page: 1, pageSize: 200 });
    expect(open.total).toBe(
      dataset.exceptions.filter((e) => e.state === "OPEN").length,
    );
    expect(open.items.every((e) => e.state === "OPEN")).toBe(true);
    const resolved = exceptions.list({
      page: 1,
      pageSize: 200,
      state: "RESOLVED",
    });
    expect(resolved.total).toBeGreaterThan(0);
    expect(resolved.items.every((e) => e.state === "RESOLVED")).toBe(true);
  });

  it("shows the expected and found values of a packing-list mismatch", () => {
    const row = exceptions
      .list({ page: 1, pageSize: 200 })
      .items.find((e) => e.ruleId === "mock.sample-quantity");
    expect(row?.expected.value).toMatch(/^\d+$/);
    expect(row?.actual.value).toMatch(/^\d+$/);
    expect(row?.expected.value).not.toBe(row?.actual.value);
    expect(row?.id).toMatch(/^EXC-\d{8}-\d{4}$/);
  });
});

describe("the exceptions search", () => {
  it("narrows the queue to rows that mention the text", () => {
    const all = exceptions.list({ page: 1, pageSize: 50 });
    const first = all.items[0];
    if (!first) throw new Error("No sample exceptions");
    const found = exceptions.list({
      page: 1,
      pageSize: 50,
      search: first.orderNo,
    });
    expect(found.items.map((e) => e.orderNo)).toContain(first.orderNo);
    expect(found.total).toBeLessThan(all.total);
    expect(
      exceptions.list({ page: 1, pageSize: 50, search: "zzz" }).total,
    ).toBe(0);
  });
});

describe("the exceptions queue's values, by who asks (#291)", () => {
  const ALL = { page: 1, pageSize: 200, state: "ALL" } as const;
  const priceRow = (viewer: "SUPPORT" | "WAREHOUSE") =>
    queue.list(ALL, viewer).items.find((e) => e.ruleId === "mock.sample-price");

  it("masks a price check's values for a role without prices, and shows them to one with prices", () => {
    const hidden = priceRow("WAREHOUSE");
    const shown = priceRow("SUPPORT");
    for (const name of ["expected", "actual", "difference"] as const) {
      expect(hidden?.[name], name).toMatchObject({
        masked: true,
        value: null,
        reason: "price",
      });
      expect(shown?.[name].masked, name).toBe(false);
      expect(shown?.[name].value, name).toMatch(/\d+\.\d{2}/);
    }
    for (const row of queue.list(ALL, "WAREHOUSE").items) {
      exceptionSchema.parse(row);
      if (row.ruleId !== "mock.sample-price")
        expect(row.expected.masked, row.id).toBe(false);
    }
  });

  it("searches only what the person asking may see: a price by its figure for Support, nothing for Warehouse", () => {
    const figure = priceRow("SUPPORT")?.actual.value;
    if (!figure) throw new Error("No price exception in the sample data");
    const search = { ...ALL, search: figure };
    const found = queue.list(search, "SUPPORT");
    expect(found.items.map((e) => e.ruleId)).toContain("mock.sample-price");
    expect(found.samples).toBeGreaterThan(0);
    const none = queue.list(search, "WAREHOUSE");
    // The samples are counted apart from the total (#703): neither may say it.
    expect(none).toMatchObject({ items: [], total: 0, samples: 0 });
  });

  it("still finds a quantity mismatch by a value every role can see", () => {
    const row = queue
      .list(ALL, "WAREHOUSE")
      .items.find((e) => e.ruleId === "mock.sample-quantity");
    const wording = row?.difference.value;
    if (!wording) throw new Error("No quantity exception in the sample data");
    for (const viewer of ["WAREHOUSE", "SUPPORT"] as const) {
      const found = queue.list({ ...ALL, search: wording }, viewer);
      expect(
        found.items.map((e) => e.id),
        viewer,
      ).toContain(row.id);
    }
  });
});

describe("the status port", () => {
  it("answers from the sample states and knows nothing of unknown orders", async () => {
    const order = firstOrder();
    expect((await reader.statusOf(order.header.no))?.status.label).toBeTruthy();
    expect(await reader.statusOf("SO-NOPE")).toBeNull();
  });
});

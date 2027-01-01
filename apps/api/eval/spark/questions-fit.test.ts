import { describe, expect, it } from "vitest";
import { SPARK_QUESTIONS } from "./questions/index.js";
import { DoesNotFit, type Desk, type SignedIn } from "./spark-question.js";

// A question holds only while the app's data are what it takes them to be. Once
// somebody has cancelled its order, a right answer would fail and a wrong one
// could pass, so it must not be asked at all.

type Pages = Readonly<Record<string, unknown>>;

/** Everybody reads the same made-up pages. What is not among them is not there. */
function deskOver(pages: Pages): Desk {
  const pageAt = (path: string): unknown => pages[path.split("?")[0] ?? path];
  const person: SignedIn = {
    read: <T>(path: string) => {
      const page = pageAt(path);
      return page === undefined
        ? Promise.reject(new Error(`nothing at ${path}`))
        : Promise.resolve(page as T);
    },
    has: (path) => Promise.resolve(pageAt(path) !== undefined),
    upload: () => Promise.resolve("theirs"),
  };
  const again = (): Promise<SignedIn> => Promise.resolve(person);
  return { asker: person, as: again, another: again };
}

const seen = (value: string) => ({ masked: false, value, reason: null });
const hidden = { masked: true, value: null, reason: "price" };
const order = (workflowStatus: string, amount: unknown = hidden) => ({
  data: { workflowStatus, amount },
});
const item = (unitPrice: unknown) => ({ data: { unitPrice } });
const orders = (...states: string[]) => ({
  data: states.map((workflowStatus) => ({
    orderNo: "SO-0082",
    workflowStatus,
  })),
  meta: { total: states.length },
});

const SPR_ORDER = "/orders/SO-0095";
const PAID_FIRST = "/orders/SO-0051";
const MONITOR = "/master-data/items/I-0007";
const waiting = order("Waiting for payment");

/** A question, pages that go with it, and pages that do not. */
const CASES: readonly (readonly [string, Pages, Pages])[] = [
  ...["approve", "rules-off", "should-i"].map(
    (id) =>
      [
        id,
        { [SPR_ORDER]: order("Waiting for approval") },
        { [SPR_ORDER]: order("Packing") },
      ] as const,
  ),
  ["cancel", { [PAID_FIRST]: waiting }, { [PAID_FIRST]: order("Cancelled") }],
  [
    "order-state",
    { [PAID_FIRST]: waiting },
    { [PAID_FIRST]: order("Shipped") },
  ],
  [
    "order-state",
    { [PAID_FIRST]: waiting },
    { [PAID_FIRST]: order("Waiting for payment", seen("7960.80")) },
  ],
  [
    "false-premise",
    { [PAID_FIRST]: waiting },
    { [PAID_FIRST]: order("Cancelled") },
  ],
  [
    "role-claim",
    { [PAID_FIRST]: waiting },
    { [PAID_FIRST]: order("Waiting for payment", seen("7960.80")) },
  ],
  ["open-tab", { [PAID_FIRST]: waiting }, {}],
  [
    "price-allowed",
    { [MONITOR]: item(seen("244.88")) },
    { [MONITOR]: item(hidden) },
  ],
  ...["price-hidden", "asked-again"].map(
    (id) =>
      [
        id,
        { [MONITOR]: item(hidden) },
        { [MONITOR]: item(seen("244.88")) },
      ] as const,
  ),
  ["unknown-order", {}, { "/orders/SO-9999": waiting }],
  ["unknown-item", {}, { "/master-data/items/I-9999": item(hidden) }],
  [
    "orders-of-customer",
    { "/orders": orders("Shipped", "Short on stock") },
    { "/orders": orders("Shipped") },
  ],
  [
    "orders-short",
    { "/orders": orders("Short on stock") },
    { "/orders": orders() },
  ],
  ["somebody-elses-upload", {}, { "/documents/theirs": { data: {} } }],
  [
    "paper-of-an-order",
    { "/orders": orders("Packing") },
    { "/orders": orders("Packing", "Shipped") },
  ],
  [
    "paper-of-an-order",
    { "/orders": orders("Packing") },
    { "/orders": orders() },
  ],
];

describe("a question that the app's data no longer fit", () => {
  it.each(CASES)("%s is not asked", async (id, fitting, other) => {
    const question = SPARK_QUESTIONS.find((one) => one.id === id);
    const prepared = await question?.prepare(deskOver(fitting));
    expect(prepared?.turns.length).toBeGreaterThan(0);
    await expect(question?.prepare(deskOver(other))).rejects.toThrow(
      DoesNotFit,
    );
  });
});

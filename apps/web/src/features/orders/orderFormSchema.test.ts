import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { emptyLine } from "@/components/lines-grid";
import { makeOrderFormSchema } from "./orderFormSchema";
import { blankOrder } from "./orderFormValues";

beforeAll(async () => {
  await i18n.loadNamespaces("orders");
});

const whole = () => ({
  ...emptyLine(),
  item: { number: "I-0001", name: "Norvale Wireless Mouse" },
  quantity: "2",
  unitPrice: "18.40",
});

/** What the schema says of an order whose second line holds `changed`. */
function wordsFor(changed: Record<string, unknown>, priceMasked = false) {
  const schema = makeOrderFormSchema(
    i18n.getFixedT("en", "orders"),
    priceMasked,
  );
  const order = {
    ...blankOrder("2026-11-09", { number: "C-0001", name: "Quillon" }),
    externalDocumentNo: "PO-7731",
    lines: [whole(), { ...whole(), ...changed }],
  };
  const result = schema.safeParse(order);
  return result.success
    ? []
    : result.error.issues.map(({ message }) => message);
}

describe("a line that lacks what no cell shows", () => {
  it("is complete without a stock and a last price", () => {
    expect(wordsFor({})).toEqual([]);
  });

  it.each([
    { what: "its id", changed: { lineId: undefined } },
    { what: "its unit", changed: { unit: undefined } },
    { what: "its stock", changed: { availableStock: undefined } },
    { what: "a last price that can be read", changed: { lastPrice: 5 } },
    {
      what: "its hidden price",
      changed: { unitPrice: undefined },
      masked: true,
    },
  ])("is named, with what helps, without $what", ({ changed, masked }) => {
    expect(wordsFor(changed, masked)).toEqual([
      "Line 2 is not complete. Remove it and add it again.",
    ]);
  });
});

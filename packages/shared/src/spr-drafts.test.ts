import { describe, expect, it } from "vitest";
import { multiplyDecimal } from "./money.js";
import {
  createSprSchema,
  patchSprSchema,
  voidSprSchema,
} from "./spr-drafts.js";

const draft = {
  itemNo: "I-0001",
  vendorNo: "V-0001",
  quantity: "150",
  reason: "",
  needBy: null,
};
const takes = (patch: Record<string, unknown>) =>
  createSprSchema.safeParse({ ...draft, ...patch }).success;

describe("what a draft of an SPR may hold", () => {
  it("may be without a cost, a reason and a day", () => {
    expect(createSprSchema.parse(draft)).toEqual(draft);
  });

  it.each(["itemNo", "vendorNo", "quantity", "reason", "needBy"])(
    "guesses no %s that is not sent",
    (field) => {
      expect(takes({ [field]: undefined })).toBe(false);
    },
  );

  it("drops a figure of the stock, and whatever else it does not know", () => {
    expect(
      createSprSchema.parse({
        ...draft,
        inventory: "9000",
        qtyOnSalesOrder: "0",
        sold3m: "1",
        stock: { inventory: "9000" },
        recordNo: "SPR-20270101-9001",
        captureState: "submitted",
        createdBy: "somebody else",
      }),
    ).toEqual(draft);
  });

  it.each(["1", "0.001", "12.5", "150.000", "999999999.999"])(
    "takes %s as a quantity",
    (quantity) => {
      expect(takes({ quantity })).toBe(true);
    },
  );

  it.each([
    "0",
    "0.000",
    "00",
    "-1",
    "1.2345",
    "1000000000",
    "1,000",
    "1e3",
    ".5",
    "5.",
    " 5",
    "5\n",
    "",
    "ten",
  ])("refuses %j as a quantity", (quantity) => {
    expect(takes({ quantity })).toBe(false);
  });

  it.each(["0.01", "12.5", "12.50", "999999.99"])(
    "takes %s as a cost",
    (unitCost) => {
      expect(takes({ unitCost })).toBe(true);
    },
  );

  it.each(["0", "0.00", "-1.00", "1.999", "1000000.00", "$5", "", "5\n"])(
    "refuses %j as a cost",
    (unitCost) => {
      expect(takes({ unitCost })).toBe(false);
    },
  );

  it("can always work out the amount, so none is refused for it", () => {
    const most = multiplyDecimal("999999999.999", "999999.99");
    // What a column of money holds: sixteen digits before the point.
    expect(most).toMatch(/^\d{1,16}(\.\d+)?$/);
  });

  it.each(["2027-01-28", "2028-02-29", "2000-01-01"])(
    "takes the day %s",
    (needBy) => {
      expect(takes({ needBy })).toBe(true);
    },
  );

  it.each([
    "2027-02-29",
    "2027-13-01",
    "2027-1-28",
    "28-01-2027",
    "2027-01-28T00:00:00.000Z",
    "1999-12-31",
    "0000-01-01",
    "",
  ])("refuses %j as a day, and names one problem", (needBy) => {
    const answer = createSprSchema.safeParse({ ...draft, needBy });
    expect(answer.error?.issues).toHaveLength(1);
  });

  it("says what is wrong with a day", () => {
    const wordsFor = (needBy: string) =>
      createSprSchema
        .safeParse({ ...draft, needBy })
        .error?.issues.map(({ message }) => message);
    expect(wordsFor("2027-02-29")).toEqual([
      "Use a day that exists, such as 2027-02-01.",
    ]);
    expect(wordsFor("1999-12-31")).toEqual(["Use a day from 2000-01-01 on."]);
  });

  it("takes a reason of 500 characters without the spaces around it, and no longer one", () => {
    const longest = "x".repeat(500);
    expect(
      createSprSchema.parse({ ...draft, reason: `  ${longest}\n` }).reason,
    ).toBe(longest);
    expect(takes({ reason: `${longest}x` })).toBe(false);
  });

  it.each(["itemNo", "vendorNo"])("refuses an empty %s", (field) => {
    expect(takes({ [field]: " " })).toBe(false);
  });
});

describe("a change of a draft", () => {
  it("is what was sent, and the version that was read", () => {
    const change = { version: 1, needBy: null, reason: "" };
    expect(patchSprSchema.parse(change)).toEqual(change);
  });

  it("says so when nothing was sent", () => {
    expect(
      patchSprSchema
        .safeParse({ version: 3 })
        .error?.issues.map(({ message }) => message),
    ).toEqual(["Send at least one field to change"]);
  });

  it.each([
    ["nothing to change", { version: 3 }],
    ["only a field that a draft does not take", { version: 3, sold3m: "9" }],
    ["no version", { quantity: "5" }],
    ["a version as text", { version: "3", quantity: "5" }],
    ["a version that no draft has", { version: 0, quantity: "5" }],
    ["a quantity of nothing", { version: 3, quantity: "0" }],
  ])("is refused with %s", (_, change) => {
    expect(patchSprSchema.safeParse(change).success).toBe(false);
  });
});

describe("giving a draft up", () => {
  it("needs a reason and the version that was read", () => {
    const given = { version: 1, reason: "x".repeat(500) };
    expect(
      voidSprSchema.parse({ ...given, reason: ` ${given.reason} ` }),
    ).toEqual(given);
    expect(voidSprSchema.parse({ ...given, reason: "x" }).reason).toBe("x");
    for (const wrong of [
      { version: 1 },
      { ...given, reason: "  " },
      { ...given, reason: `${given.reason}x` },
      { reason: given.reason },
      { ...given, version: 0 },
      { ...given, version: 1.5 },
    ])
      expect(voidSprSchema.safeParse(wrong).success).toBe(false);
  });
});

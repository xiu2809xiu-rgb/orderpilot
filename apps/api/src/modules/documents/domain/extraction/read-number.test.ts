import { describe, expect, it } from "vitest";
import { readMoney, readQuantity } from "./read-number.js";

const money = (printed: string) => {
  const reading = readMoney(printed);
  return reading.ok ? reading.value : reading.problem;
};
const quantity = (printed: string) => {
  const reading = readQuantity(printed);
  return reading.ok ? reading.value : reading.problem;
};

describe("reading a printed amount", () => {
  it.each([
    ["7,149.60", "7149.60"],
    ["7149.6", "7149.60"],
    ["12,34,567.89", "1234567.89"],
    ["1 234,50", "1234.50"],
    ["1\u00A0234.50", "1234.50"],
    ["1\u0085234.50", "1234.50"],
    ["USD\u0085 7,149.60", "7149.60"],
    ["1\u202F234,50", "1234.50"],
    ["1,234,567", "1234567.00"],
    ["1.234.567", "1234567.00"],
    ["12,50", "12.50"],
    ["1,5", "1.50"],
    ["1.2345", "1.2345"],
    ["0,500", "0.50"],
    [".500", "0.50"],
    ["USD 7,149.60", "7149.60"],
    ["7,149.60 USD", "7149.60"],
    ["usd 7,149.60", "7149.60"],
    ["$7,149.60", "7149.60"],
    ["US$ 7,149.60", "7149.60"],
    ["Rs. 1,23,456.00", "123456.00"],
    ["\u20AC 12,50", "12.50"],
    ["-12.50", "-12.50"],
    ["\u221212.50", "-12.50"],
    ["(12.50)", "-12.50"],
    ["-$12.50", "-12.50"],
    ["0.00", "0.00"],
  ])(
    "reads amounts written the Western, Indian and European way: %s",
    (printed, value) => {
      expect(money(printed)).toBe(value);
    },
  );

  it("reads 1.234,50 as 1234.50 and leaves 1,234 and 1.234 empty (AC 3)", () => {
    expect(money("1.234,50")).toBe("1234.50");
    for (const printed of ["1,234", "1.234", "12,345", "999,999"]) {
      expect(money(printed), printed).toBe("number_ambiguous");
    }
  });

  it("refuses grouping that is not Western or Indian, more than 4 decimals, more than 15 whole digits and other letters", () => {
    for (const printed of [
      "1,2345.00",
      "12,34.50",
      "1,000,00",
      "1.23456",
      "1234567890123456",
      "XYZ 12",
      "12.50 apples",
      "1,234.50.00",
      "12.",
      "1  234",
      "--5",
      "((5))",
      "USD USD 5",
      "",
      "abc",
    ]) {
      expect(money(printed), printed).toBe("bad_format");
    }
    expect(money("999999999999999.99")).toBe("999999999999999.99");
  });

  it("reads quantities, with a unit word, as whole numbers", () => {
    const cases: readonly (readonly [string, string])[] = [
      ["50", "50"],
      ["1,200", "1200"],
      ["1.200", "1200"],
      ["1 200", "1200"],
      ["1 000", "1000"],
      ["1,20,000", "120000"],
      ["1,000,000", "1000000"],
      ["1,200.000", "1200"],
      ["12.00", "12"],
      ["12,00", "12"],
      ["12.0000", "12"],
      ["10 pcs", "10"],
      ["10 PCS.", "10"],
      ["10 EA", "10"],
      ["10pcs", "10"],
      ["10\u0085pcs", "10"],
      ["1\u0085200", "1200"],
      ["3 ctns", "3"],
      ["7 Boxes", "7"],
      ["007", "7"],
    ];
    for (const [printed, value] of cases) {
      expect(quantity(printed), printed).toBe(value);
    }
  });

  it("leaves a quantity of 1,000 or 10.000 empty, and reads 1,200 as 1200", () => {
    for (const printed of ["1,000", "10.000", "12,000", "2,000 EA"]) {
      expect(quantity(printed), printed).toBe("number_ambiguous");
    }
    expect(quantity("1,200")).toBe("1200");
    for (const printed of [
      "12.5",
      "0",
      "-3",
      "1,2345",
      "ten",
      "",
      "0,500",
      "5 apples",
    ]) {
      expect(quantity(printed), printed).toBe("bad_format");
    }
  });
});

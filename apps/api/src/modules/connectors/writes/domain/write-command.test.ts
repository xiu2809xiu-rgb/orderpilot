import { describe, expect, it } from "vitest";
import { customer, order, receive } from "./write-fixtures.js";
import { writeCommandSchema } from "./write-command.js";

const refused = (value: unknown): boolean =>
  !writeCommandSchema.safeParse(value).success;

describe("the write commands", () => {
  it("accepts the three commands as they are written", () => {
    for (const command of [customer, order, receive]) {
      expect(writeCommandSchema.safeParse(command).success).toBe(true);
    }
  });

  it("refuses a command with a bank field, an unknown field, a currency other than USD, a lower-case country, a quantity of zero, 51 lines", () => {
    expect(refused({ ...customer, iban: "XX00 0000" })).toBe(true);
    expect(refused({ ...customer, bankAccountNo: "000" })).toBe(true);
    expect(refused({ ...customer, swiftCode: "AAAABBCC" })).toBe(true);
    expect(refused({ ...customer, nickname: "x" })).toBe(true);
    expect(refused({ ...customer, currencyCode: "EUR" })).toBe(true);
    expect(refused({ ...customer, country: "sg" })).toBe(true);
    expect(refused({ ...customer, displayName: "" })).toBe(true);
    expect(
      refused({ ...order, lines: [{ itemNo: "I-0001", quantity: "0" }] }),
    ).toBe(true);
    expect(
      refused({ ...order, lines: [{ itemNo: "I-0001", quantity: "0.00000" }] }),
    ).toBe(true);
    expect(
      refused({
        ...order,
        lines: [{ itemNo: "I-0001", quantity: "1.123456" }],
      }),
    ).toBe(true);
    const many = Array.from({ length: 51 }, () => order.lines[0]);
    expect(refused({ ...order, lines: many })).toBe(true);
    expect(refused({ ...order, lines: many.slice(0, 50) })).toBe(false);
    expect(refused({ ...order, lines: [] })).toBe(true);
    expect(
      refused({
        ...order,
        lines: [{ itemNo: "I-0001", quantity: "1", iban: "x" }],
      }),
    ).toBe(true);
  });

  it("refuses a number that could change a filter, and a date that is not a date", () => {
    expect(refused({ ...order, vendorNo: "V-1' or 1 eq 1" })).toBe(true);
    expect(refused({ ...order, orderDate: "2026-13-40" })).toBe(true);
    expect(refused({ ...receive, purchaseOrderNo: "po-0001" })).toBe(true);
  });

  it("refuses a receipt that names no vendor and no lines, so the approver is never shown a bare number", () => {
    const bare = Object.fromEntries(
      Object.entries(receive).filter(([key]) => key !== "expected"),
    );
    expect(refused(bare)).toBe(true);
    expect(
      refused({ ...receive, expected: { vendorNo: "V-0001", lines: [] } }),
    ).toBe(true);
    expect(
      refused({ ...receive, expected: { lines: receive.expected.lines } }),
    ).toBe(true);
  });
});

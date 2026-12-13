import { describe, expect, it } from "vitest";
import { PoCrossChecks, type TotalNumbers } from "./cross-checks.js";

const checks = new PoCrossChecks();
const none: TotalNumbers = {
  subtotal: null,
  tax: null,
  freight: null,
  total: null,
};

describe("the checks of a PO against itself", () => {
  it("checks quantity times unit price to the cent, with no tolerance", () => {
    const line = (quantity: string, unitPrice: string, amount: string) =>
      checks.multiplies({ quantity, unitPrice, amount });
    expect(line("10", "5.00", "50.00")).toBe(true);
    expect(line("10", "5.00", "55.00")).toBe(false);
    expect(line("3", "0.335", "1.01")).toBe(true);
    expect(line("3", "0.335", "1.00")).toBe(false);
    expect(line("30", "238.32", "7149.60")).toBe(true);
    expect(line("50", "14.25", "712.50")).toBe(true);
    // One cent out is a mismatch.
    expect(line("50", "14.25", "712.51")).toBe(false);
  });

  it("does not check a line with a missing or too large value", () => {
    expect(
      checks.multiplies({ quantity: null, unitPrice: "5", amount: "50" }),
    ).toBeNull();
    expect(
      checks.multiplies({ quantity: "10", unitPrice: null, amount: "50" }),
    ).toBeNull();
    expect(
      checks.multiplies({ quantity: "10", unitPrice: "5", amount: null }),
    ).toBeNull();
    expect(
      checks.multiplies({
        quantity: "999999999999999",
        unitPrice: "999999999999999",
        amount: "1.00",
      }),
    ).toBeNull();
    expect(
      checks.multiplies({ quantity: "10", unitPrice: "5", amount: "lots" }),
    ).toBeNull();
  });

  it("checks the line amounts against the subtotal, or against the total with tax and freight", () => {
    expect(
      checks.addsUp(["50.00", "25.00"], { ...none, total: "75.00" }),
    ).toEqual({
      subtotal: null,
      total: true,
      linesComparedWith: "total",
    });
    expect(
      checks.addsUp(["50.00", "25.00"], { ...none, total: "70.00" }),
    ).toEqual({
      subtotal: null,
      total: false,
      linesComparedWith: "total",
    });
    expect(
      checks.addsUp(["50.00", "25.00"], {
        subtotal: "75.00",
        tax: "6.75",
        freight: "10.00",
        total: "91.75",
      }),
    ).toEqual({ subtotal: true, total: true, linesComparedWith: "subtotal" });
    expect(
      checks.addsUp(["50.00", "25.00"], {
        subtotal: "80.00",
        tax: null,
        freight: null,
        total: "80.00",
      }),
    ).toEqual({ subtotal: false, total: true, linesComparedWith: "subtotal" });
    // Tax and freight count when the total is checked against the lines.
    expect(
      checks.addsUp(["50.00"], { ...none, tax: "4.50", total: "54.50" }).total,
    ).toBe(true);
    // Nothing printed to compare with: the lines are not checked against anything.
    expect(checks.addsUp(["50.00"], none)).toEqual({
      subtotal: null,
      total: null,
      linesComparedWith: "total",
    });
  });

  it("does not check the totals when a line amount is missing, or when a sum passes 15 digits", () => {
    const unchecked = { subtotal: null, total: null, linesComparedWith: null };
    expect(checks.addsUp([], { ...none, total: "5.00" })).toEqual(unchecked);
    expect(checks.addsUp(["50.00", null], { ...none, total: "50.00" })).toEqual(
      unchecked,
    );
    expect(
      checks.addsUp(["999999999999999.99", "999999999999999.99"], {
        ...none,
        total: "5.00",
      }),
    ).toEqual(unchecked);
    expect(
      checks.addsUp(["999999999999999.99"], {
        ...none,
        freight: "5.00",
        total: "5.00",
      }),
    ).toEqual(unchecked);
  });

  it("does not throw when the subtotal plus the tax passes 15 digits, and no sum of lines does", () => {
    const unchecked = { subtotal: null, total: null, linesComparedWith: null };
    expect(
      checks.addsUp(["1.00"], {
        subtotal: "999999999999999.99",
        tax: "999999999999999.99",
        freight: null,
        total: null,
      }),
    ).toEqual(unchecked);
    expect(
      checks.addsUp(["1.00"], {
        subtotal: "999999999999999.99",
        tax: "0.01",
        freight: "999999999999999.99",
        total: null,
      }),
    ).toEqual(unchecked);
  });

  it("checks that a line's numbers sit on the line's own rows", () => {
    const own = [{ page: 1, row: 6 }];
    expect(
      checks.rowsAgree(own, [
        { page: 1, row: 6 },
        { page: 1, row: 6 },
      ]),
    ).toBe(true);
    // A wrapped description: the part number on row 6, the description on 7.
    const wrapped = [
      { page: 1, row: 6 },
      { page: 1, row: 7 },
    ];
    expect(
      checks.rowsAgree(wrapped, [
        { page: 1, row: 6 },
        { page: 1, row: 7 },
      ]),
    ).toBe(true);
    expect(checks.rowsAgree(own, [{ page: 1, row: 7 }])).toBe(false);
    expect(checks.rowsAgree(own, [{ page: 2, row: 6 }])).toBe(false);
    expect(
      checks.rowsAgree(
        [
          { page: 1, row: 6 },
          { page: 2, row: 6 },
        ],
        [],
      ),
    ).toBe(false);
    expect(checks.rowsAgree([], [{ page: 1, row: 6 }])).toBeNull();
    expect(checks.rowsAgree(own, [])).toBe(true);
  });

  it("knows Spectra as the supplier", () => {
    expect(checks.namesSupplier("Spectra Demo Pte Ltd")).toBe(true);
    expect(checks.namesSupplier("SPECTRA INNOVATIONS")).toBe(true);
    expect(checks.namesSupplier("Spectral Imports")).toBe(false);
    expect(checks.namesSupplier("Zarnoth Trading Ltd")).toBe(false);
    expect(checks.namesSupplier(null)).toBe(false);
  });
});

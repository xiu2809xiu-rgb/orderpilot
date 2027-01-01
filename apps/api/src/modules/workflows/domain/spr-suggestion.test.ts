import { describe, expect, it } from "vitest";
import { SprSuggestion } from "./spr-suggestion.js";

const stock = { inventory: "20", qtyOnSalesOrder: "20", qtyOnPurchOrder: "22" };

describe("SprSuggestion", () => {
  it("works out available stock as Inventory minus Qty. on Sales Order plus Qty. on Purch. Order", () => {
    expect(SprSuggestion.availableStock(stock)).toBe("22.00");
    expect(
      SprSuggestion.availableStock({
        inventory: "10",
        qtyOnSalesOrder: "30",
        qtyOnPurchOrder: "0",
      }),
    ).toBe("-20.00");
  });

  it("suggests the shortfall, with the figures behind it", () => {
    const basis = SprSuggestion.fromShortfall({ ordered: "120", ...stock });
    expect(basis).toEqual({
      ordered: "120",
      ...stock,
      availableStock: "22.00",
      shortfall: "98.00",
    });
  });

  it("suggests nothing when the stock covers the order exactly or with room", () => {
    expect(SprSuggestion.fromShortfall({ ordered: "22", ...stock })).toBeNull();
    expect(SprSuggestion.fromShortfall({ ordered: "5", ...stock })).toBeNull();
  });

  it("counts a negative available stock into the shortfall", () => {
    const basis = SprSuggestion.fromShortfall({
      ordered: "10",
      inventory: "5",
      qtyOnSalesOrder: "15",
      qtyOnPurchOrder: "0",
    });
    expect(basis?.availableStock).toBe("-10.00");
    expect(basis?.shortfall).toBe("20.00");
  });

  describe("for a target of months of cover", () => {
    const figures = { runRate3m: "10", availableStock: "4" };

    it("is the target times the run rate, less the available stock", () => {
      expect(SprSuggestion.forCover(figures, 3)).toBe("26.00");
      expect(SprSuggestion.forCover(figures, 1)).toBe("6.00");
    });

    it("is nothing while no target is set", () => {
      expect(SprSuggestion.forCover(figures, null)).toBeNull();
    });

    it("is nothing for an item with no sales, also when more is promised than there is", () => {
      for (const availableStock of ["4", "0", "-20"]) {
        const unsold = { runRate3m: "0", availableStock };
        expect(SprSuggestion.forCover(unsold, 3)).toBeNull();
      }
    });

    it("is nothing when the stock is at the target or above it", () => {
      for (const availableStock of ["30", "30.5", "400"]) {
        const covered = { ...figures, availableStock };
        expect(SprSuggestion.forCover(covered, 3)).toBeNull();
      }
    });

    it("is a whole unit, rounded up, because less would miss the target", () => {
      const withRate = (runRate3m: string, availableStock = "0") =>
        SprSuggestion.forCover({ runRate3m, availableStock }, 3);
      expect(withRate("41.7", "22")).toBe("104.00");
      expect(withRate("0.1")).toBe("1.00");
      // The last of the four decimals counts too.
      expect(withRate("10", "29.9999")).toBe("1.00");
      expect(withRate("10", "4.5")).toBe("26.00");
    });

    it("counts what is already promised to orders on top", () => {
      const short = { ...figures, availableStock: "-20" };
      expect(SprSuggestion.forCover(short, 3)).toBe("50.00");
    });
  });
});

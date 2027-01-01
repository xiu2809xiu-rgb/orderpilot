import { describe, expect, it } from "vitest";
import {
  ConflictError,
  ValidationFailedError,
} from "../../../common/domain-error.js";
import { storedDraft } from "../testing/stored-draft.contract.js";

const asked = {
  itemNo: "I-0001",
  vendorNo: "V-0001",
  quantity: "150",
  unitCost: "12.34",
  reason: "Two months of stock are left",
  needBy: "2026-11-22",
};

describe("a draft of an SPR", () => {
  it("can be changed until it is void", () => {
    expect(storedDraft().isDraft).toBe(true);
    expect(() => {
      storedDraft().requireDraft();
    }).not.toThrow();
    const given = storedDraft({ captureState: "void" });
    expect(given.isDraft).toBe(false);
    expect(() => {
      given.requireDraft();
    }).toThrow(
      new ConflictError(
        "SPR SPR-20261108-0001 is void, so it cannot be changed. Only a draft can.",
      ),
    );
  });

  it("keeps everything that a change does not name", () => {
    const edit = (sent: object) =>
      storedDraft().edit(sent, "99.00", "PRODUCT_MANAGER");
    expect(edit({})).toEqual(asked);
    expect(edit({ quantity: "20" })).toEqual({ ...asked, quantity: "20" });
    expect(edit({ vendorNo: "V-0002" })).toEqual({
      ...asked,
      vendorNo: "V-0002",
    });
    expect(edit({ unitCost: "9.50" })).toEqual({ ...asked, unitCost: "9.50" });
  });

  it("can lose its reason and its day again", () => {
    expect(
      storedDraft().edit(
        { reason: "", needBy: null },
        "99.00",
        "PRODUCT_MANAGER",
      ),
    ).toEqual({ ...asked, reason: "", needBy: null });
  });

  it("takes the cost of another item from that item's card, and keeps its own for the same one", () => {
    const draft = storedDraft();
    expect(
      draft.edit({ itemNo: "I-0002" }, "99.00", "PRODUCT_MANAGER").unitCost,
    ).toBe("99.00");
    expect(
      draft.edit({ itemNo: "I-0001" }, "99.00", "PRODUCT_MANAGER").unitCost,
    ).toBe("12.34");
  });

  it("lets a role that may not see a cost change the rest, and no cost", () => {
    const draft = storedDraft();
    expect(draft.edit({ quantity: "20" }, "99.00", "SUPPORT")).toEqual({
      ...asked,
      quantity: "20",
    });
    expect(() =>
      draft.edit({ quantity: "20", unitCost: "9.50" }, "99.00", "SUPPORT"),
    ).toThrow(ValidationFailedError);
  });

  it("says which fields a save changes, by name and never by value", () => {
    const draft = storedDraft();
    expect(draft.changesIn(asked)).toEqual([]);
    expect(
      draft.changesIn({ ...asked, quantity: "150.000", unitCost: "12.340" }),
    ).toEqual([]);
    expect(
      draft.changesIn({
        itemNo: "I-0002",
        vendorNo: "V-0002",
        quantity: "150.001",
        unitCost: "12.35",
        reason: "",
        needBy: null,
      }),
    ).toEqual([
      "itemNo",
      "vendorNo",
      "quantity",
      "unitCost",
      "reason",
      "needBy",
    ]);
    expect(draft.changesIn({ ...asked, needBy: "2026-11-23" })).toEqual([
      "needBy",
    ]);
  });

  it("stands in the list as one that nobody has asked for, with whoever raises SPRs since it was started", () => {
    expect(storedDraft().toFacts()).toEqual({
      state: "draft",
      held: { by: "PRODUCT_MANAGER", since: "2026-11-08T02:00:00.000Z" },
      recordNo: "SPR-20261108-0001",
      source: "stored",
      itemNo: "I-0001",
      vendorNo: "V-0001",
      quantity: "150",
      unitCost: "12.34",
      currencyCode: "USD",
      requestedBy: null,
      requestedAt: null,
      needBy: "2026-11-22",
      purchaseOrderNo: null,
      orderNo: null,
    });
  });

  it("waits for nobody once it is void", () => {
    expect(storedDraft({ captureState: "void" }).toFacts()).toMatchObject({
      state: "void",
      held: null,
    });
  });
});

import { SprDraft, type StoredSprDraft } from "../domain/spr-draft.js";

/** A draft as the repository hands it out. A test says what matters to it. */
export const storedDraft = (patch: Partial<StoredSprDraft> = {}): SprDraft =>
  new SprDraft({
    recordNo: "SPR-20261108-0001",
    captureState: "draft",
    itemNo: "I-0001",
    vendorNo: "V-0001",
    quantity: "150",
    unitCost: "12.34",
    reason: "Two months of stock are left",
    needBy: "2026-11-22",
    stock: {
      inventory: "84",
      qtyOnSalesOrder: "30",
      qtyOnPurchOrder: "20",
      sold3m: "126",
      cover: "lasts",
      readAt: new Date("2026-11-08T03:00:00.000Z"),
    },
    version: 1,
    createdAt: new Date("2026-11-08T02:00:00.000Z"),
    updatedAt: new Date("2026-11-08T03:00:00.000Z"),
    ...patch,
  });

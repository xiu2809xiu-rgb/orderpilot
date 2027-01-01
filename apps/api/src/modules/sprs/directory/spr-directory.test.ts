import { createSyntheticDataset } from "@orderpilot/synthetic-data";
import { sprSourceOf } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { storedDraft } from "../testing/stored-draft.contract.js";
import { toldSprDirectory } from "../testing/told-spr-directory.contract.js";

const dataset = createSyntheticDataset({ referenceDate: "2026-11-08" });
const source = () => dataset;

function sampleWith(status: "suggested" | "submitted" | "approved") {
  const spr = dataset.sprs.find((candidate) => candidate.status === status);
  if (!spr) throw new Error(`no ${status} sample`);
  return spr;
}

describe("the SPR directory", () => {
  it("hands on every sample with what it asks for", async () => {
    const all = await toldSprDirectory(source).directory.list();
    expect(all).toHaveLength(dataset.sprs.length);
    expect(
      all.every(({ recordNo }) => sprSourceOf(recordNo) === "sample"),
    ).toBe(true);
    const spr = sampleWith("approved");
    expect(all.find(({ recordNo }) => recordNo === spr.recordNo)).toEqual({
      state: "ordered",
      held: null,
      recordNo: spr.recordNo,
      source: "sample",
      itemNo: spr.itemNo,
      vendorNo: spr.vendorNo,
      quantity: spr.quantity,
      unitCost: spr.unitCost,
      currencyCode: "USD",
      requestedBy: spr.requestedBy,
      requestedAt: spr.requestedAt,
      needBy: spr.needBy,
      purchaseOrderNo: spr.navisionNo,
      orderNo: spr.orderNo,
    });
  });

  it("says that an SPR is ordered exactly when it came with its purchase order", async () => {
    for (const { recordNo, state, purchaseOrderNo } of await toldSprDirectory(
      source,
    ).directory.list())
      expect(purchaseOrderNo !== null, recordNo).toBe(state === "ordered");
  });

  it("says who asked for it and when, but not of one that is only suggested", async () => {
    const all = await toldSprDirectory(source).directory.list();
    for (const { recordNo, state, requestedBy, requestedAt } of all) {
      const spr = dataset.sprs.find((one) => one.recordNo === recordNo);
      expect({ requestedBy, requestedAt }, recordNo).toEqual(
        state === "suggested"
          ? { requestedBy: null, requestedAt: null }
          : { requestedBy: spr?.requestedBy, requestedAt: spr?.requestedAt },
      );
    }
  });

  it("asks where the orders stand once for the whole list, and only for the SPRs that hang on it", async () => {
    const { directory, asked } = toldSprDirectory(source);
    await directory.list();
    expect(asked).toEqual([
      dataset.sprs
        .filter(({ status }) => status !== "approved")
        .map(({ orderNo }) => orderNo),
    ]);
  });

  it("follows the order that a sample covers", async () => {
    const spr = sampleWith("suggested");
    const { directory } = toldSprDirectory(source, {
      [spr.orderNo]: {
        status: "AwaitingSpr",
        resumeTo: null,
        sprRaised: true,
        since: new Date("2026-11-08T09:00:00.000Z"),
      },
    });
    const [shown] = (await directory.list()).filter(
      ({ recordNo }) => recordNo === spr.recordNo,
    );
    expect(shown).toMatchObject({
      state: "with-approvers",
      held: { by: "APPROVER", since: "2026-11-08T09:00:00.000Z" },
      requestedBy: spr.requestedBy,
      requestedAt: spr.requestedAt,
    });
  });

  it("asks whether the vendor PO is placed once, and only for the SPRs that are approved", async () => {
    const [first, second] = dataset.sprs.filter(
      ({ status }) => status === "submitted",
    );
    if (!first || !second) throw new Error("too few submitted samples");
    const approved = {
      status: "SprApproved",
      resumeTo: null,
      sprRaised: true,
      since: new Date("2026-11-08T09:00:00.000Z"),
    } as const;
    const { directory, asked, askedPlaced } = toldSprDirectory(
      source,
      { [first.orderNo]: approved, [second.orderNo]: approved },
      [second.orderNo],
    );
    const all = await directory.list();
    const shown = (recordNo: string) =>
      all.find((spr) => spr.recordNo === recordNo);
    expect(shown(first.recordNo)).toMatchObject({
      state: "approved",
      held: { by: "PRODUCT_MANAGER", since: "2026-11-08T09:00:00.000Z" },
    });
    expect(shown(second.recordNo)).toMatchObject({
      state: "ordered",
      held: null,
      purchaseOrderNo: null,
    });
    expect(asked).toHaveLength(1);
    expect(askedPlaced).toEqual([[first.orderNo, second.orderNo]]);
  });

  it("hands on what is stored after the samples, and asks the workflow nothing about it", async () => {
    const draft = storedDraft();
    const given = storedDraft({
      recordNo: "SPR-20261108-0002",
      captureState: "void",
    });
    const { directory, asked } = toldSprDirectory(
      source,
      {},
      [],
      [draft, given],
    );
    const all = await directory.list();
    expect(all).toHaveLength(dataset.sprs.length + 2);
    expect(all.slice(-2)).toEqual([draft.toFacts(), given.toFacts()]);
    expect(asked.flat()).not.toContain(null);
  });

  it("keeps the stored ones to the item too", async () => {
    const { itemNo } = sampleWith("submitted");
    const draft = storedDraft({ itemNo });
    const { directory } = toldSprDirectory(
      source,
      {},
      [],
      [draft, storedDraft({ itemNo: "I-9999" })],
    );
    const found = await directory.list({ itemNo });
    expect(found.every((spr) => spr.itemNo === itemNo)).toBe(true);
    expect(found.filter((spr) => spr.source === "stored")).toEqual([
      draft.toFacts(),
    ]);
  });

  it("keeps to one item when it is asked for one", async () => {
    const spr = sampleWith("submitted");
    const { directory, asked } = toldSprDirectory(source);
    const found = await directory.list({ itemNo: spr.itemNo });
    expect(found.map(({ recordNo }) => recordNo)).toEqual(
      dataset.sprs
        .filter(({ itemNo }) => itemNo === spr.itemNo)
        .map(({ recordNo }) => recordNo),
    );
    expect(asked).toEqual([[spr.orderNo]]);
  });

  it("asks nothing for an item that no open SPR is for", async () => {
    const { directory, asked, askedPlaced } = toldSprDirectory(source);
    expect(await directory.list({ itemNo: "I-9999" })).toEqual([]);
    await directory.list({ itemNo: sampleWith("approved").itemNo });
    expect(asked).toEqual([]);
    // And no second question while none of them is approved.
    await directory.list();
    expect(askedPlaced).toEqual([]);
  });
});

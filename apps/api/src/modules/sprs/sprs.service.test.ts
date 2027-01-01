import { createSyntheticDataset } from "@orderpilot/synthetic-data";
import {
  SPR_STATES,
  sprListSchema,
  sprQuerySchema,
  type Role,
  type SprQuery,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { NotFoundError } from "../../common/domain-error.js";
import { ItemLookup } from "../master-data/item-lookup.js";
import { MockBusinessCentralMasterData } from "../master-data/mock-business-central-master-data.js";
import { VendorLookup } from "../master-data/vendor-lookup.js";
import type { SprDraft } from "./domain/spr-draft.js";
import { SprsService } from "./sprs.service.js";
import { storedDraft } from "./testing/stored-draft.contract.js";
import { toldSprDirectory } from "./testing/told-spr-directory.contract.js";

const dataset = createSyntheticDataset({ referenceDate: "2026-11-08" });
const reader = new MockBusinessCentralMasterData(() => dataset);
const serviceWith = (stored: readonly SprDraft[]) =>
  new SprsService(
    toldSprDirectory(() => dataset, {}, [], stored).directory,
    new ItemLookup(reader),
    // Only its names are asked for, which need no bank details.
    new VendorLookup(reader, undefined as never),
    {
      findByNo: (recordNo) =>
        Promise.resolve(
          stored.find((draft) => draft.stored.recordNo === recordNo) ?? null,
        ),
    },
  );
const service = serviceWith([]);
const list = (
  query: Partial<Record<keyof SprQuery, string | number>> = {},
  role: Role = "PRODUCT_MANAGER",
) => service.list(sprQuerySchema.parse(query), role);
const all = (query: Partial<Record<keyof SprQuery, string | number>> = {}) =>
  list({ pageSize: 200, ...query });

const [first] = dataset.sprs;
if (!first) throw new Error("no sample SPR");

describe("the SPR list", () => {
  it("answers what the contract says", async () => {
    const { items, ...page } = await list();
    const answer = { data: items, meta: { ...page, mock: true } };
    expect(sprListSchema.parse(answer)).toEqual(answer);
    expect(items).toHaveLength(25);
    expect(page).toEqual({
      page: 1,
      pageSize: 25,
      total: dataset.sprs.length,
      samples: dataset.sprs.length,
    });
  });

  it("shows every SPR once over its pages", async () => {
    const pages = await Promise.all(
      [1, 2, 3, 4, 5, 6].map((page) => list({ page, pageSize: 10 })),
    );
    const shown = pages.flatMap(({ items }) =>
      items.map(({ recordNo }) => recordNo),
    );
    expect(shown.toSorted()).toEqual(
      dataset.sprs.map(({ recordNo }) => recordNo).toSorted(),
    );
  });

  it("names the item and the vendor from master data", async () => {
    const item = dataset.items.find(({ no }) => no === first.itemNo);
    const vendor = dataset.vendors.find(({ no }) => no === first.vendorNo);
    const { items } = await all({ search: first.recordNo });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      item: {
        no: item?.no,
        description: item?.description,
        partNumber: item?.partNumber,
        brand: item?.brand,
      },
      vendor: { no: vendor?.no, name: vendor?.name },
    });
  });

  it("puts every SPR that waits before every one that does not", async () => {
    const { items } = await all();
    const waits = items.map(({ held }) => held !== null);
    expect(waits.lastIndexOf(true)).toBeLessThan(waits.indexOf(false));
    const since = items.flatMap(({ held }) => (held ? [held.since] : []));
    expect(since).toEqual(since.toSorted());
  });

  it("filters by status, and the statuses together are the whole list", async () => {
    const counts = await Promise.all(
      SPR_STATES.map(async (state) => {
        const { items, total } = await all({ state });
        expect(items.every((row) => row.state === state)).toBe(true);
        return total;
      }),
    );
    expect(counts.reduce((sum, count) => sum + count, 0)).toBe(
      dataset.sprs.length,
    );
  });

  it("filters by brand and by vendor", async () => {
    const brand = dataset.items.find(({ no }) => no === first.itemNo)?.brand;
    const ofBrand = await all({ brand: brand ?? "" });
    expect(ofBrand.total).toBeGreaterThan(0);
    expect(ofBrand.items.every(({ item }) => item.brand === brand)).toBe(true);
    const ofVendor = await all({ vendorNo: first.vendorNo });
    expect(ofVendor.total).toBe(
      dataset.sprs.filter(({ vendorNo }) => vendorNo === first.vendorNo).length,
    );
    // Together they narrow, and a vendor's name is no number.
    expect((await all({ brand: brand ?? "", vendorNo: "V-NONE" })).total).toBe(
      0,
    );
  });

  it("finds a stored SPR nowhere, and still says how many samples match", async () => {
    const stored = await all({ source: "stored", state: "with-approvers" });
    expect(stored.items).toEqual([]);
    expect(stored.total).toBe(0);
    expect(stored.samples).toBe(
      dataset.sprs.filter(({ status }) => status === "submitted").length,
    );
    const samples = await all({ source: "sample" });
    expect(samples.total).toBe(dataset.sprs.length);
    expect(samples.samples).toBe(dataset.sprs.length);
  });

  it("lists a stored draft beside the samples, and counts it as none of them", async () => {
    const drafts = serviceWith([
      storedDraft({ itemNo: first.itemNo, vendorNo: first.vendorNo }),
      storedDraft({ recordNo: "SPR-20261108-0002", captureState: "void" }),
    ]);
    const ask = (query: object) =>
      drafts.list(
        sprQuerySchema.parse({ pageSize: 200, ...query }),
        "PRODUCT_MANAGER",
      );
    const everything = await ask({});
    expect(everything.total).toBe(dataset.sprs.length + 2);
    expect(everything.samples).toBe(dataset.sprs.length);
    const stored = await ask({ source: "stored" });
    expect(stored.items.map(({ state }) => state)).toEqual(["draft", "void"]);
    expect(stored.samples).toBe(dataset.sprs.length);
    const draft = await ask({ state: "draft" });
    expect(draft).toMatchObject({ total: 1, samples: 0 });
    expect(draft.items[0]).toMatchObject({
      recordNo: "SPR-20261108-0001",
      source: "stored",
      item: { no: first.itemNo },
      requestedBy: null,
    });
    expect(draft.items[0]?.item.description).not.toBeNull();
  });

  it("answers a page after the last one with no rows and the same total", async () => {
    const { items, total } = await list({ page: 99 });
    expect(items).toEqual([]);
    expect(total).toBe(dataset.sprs.length);
  });

  it("does not show a masked role more by sorting or searching", async () => {
    const plain = await list({ pageSize: 200 }, "SUPPORT");
    expect(plain.items.every(({ amount }) => amount.masked)).toBe(true);
    expect(await list({ pageSize: 200, sort: "amount" }, "SUPPORT")).toEqual(
      plain,
    );
    expect(
      await list(
        { pageSize: 200, sort: "amount", direction: "desc" },
        "SUPPORT",
      ),
    ).toEqual(plain);
    for (const { amount } of dataset.sprs.slice(0, 5))
      expect((await list({ search: amount }, "SUPPORT")).total, amount).toBe(0);
  });
});

describe("one draft", () => {
  const draft = storedDraft({
    itemNo: first.itemNo,
    vendorNo: first.vendorNo,
  });
  const drafts = serviceWith([draft]);

  it("is named from master data, and masked for a role that may not see a cost", async () => {
    const item = dataset.items.find(({ no }) => no === first.itemNo);
    const seen = await drafts.one("SPR-20261108-0001", "PRODUCT_MANAGER");
    expect(seen).toMatchObject({
      recordNo: "SPR-20261108-0001",
      state: "draft",
      item: { no: first.itemNo, description: item?.description },
      unitCost: { masked: false, value: "12.34" },
    });
    expect(seen.vendor.name).not.toBeNull();
    const hidden = await drafts.one("SPR-20261108-0001", "SUPPORT");
    expect(hidden.unitCost).toMatchObject({ masked: true, value: null });
  });

  it("is not found by an unknown number, nor by a sample's: that is not stored", async () => {
    for (const recordNo of ["SPR-20261108-0002", first.recordNo])
      await expect(drafts.one(recordNo, "PRODUCT_MANAGER")).rejects.toThrow(
        NotFoundError,
      );
  });
});

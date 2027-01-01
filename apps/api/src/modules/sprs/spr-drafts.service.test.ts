import type { CreateSprBody } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import type { AuditInput, AuditService } from "../../audit/audit.service.js";
import {
  ConflictError,
  ValidationFailedError,
} from "../../common/domain-error.js";
import type { Database } from "../../database/database.js";
import { FakeClock } from "../connectors/testing/fake-runtime.contract.js";
import type {
  ItemToBuy,
  ItemToBuyLookup,
} from "../master-data/item-to-buy-lookup.js";
import type {
  KnownVendor,
  VendorLookup,
} from "../master-data/vendor-lookup.js";
import type {
  CommandReplayService,
  KeepAnswer,
} from "../workflows/command-replay.service.js";
import type { SprAsk, SprDraft, StockAtSave } from "./domain/spr-draft.js";
import { SprDraftsService, type SprWriter } from "./spr-drafts.service.js";
import type { SprNumberAllocator } from "./spr-number.allocator.js";
import type { SprRepository } from "./spr.repository.js";
import type { SprsService } from "./sprs.service.js";
import { storedDraft } from "./testing/stored-draft.contract.js";

const NO = "SPR-20261108-0001";
const by: SprWriter = {
  user: {
    id: "00000000-0000-4000-8000-000000000001",
    email: "manager@example.test",
    displayName: "Synthetic Manager",
    role: "PRODUCT_MANAGER",
  },
  ip: null,
  traceId: "t-1",
};
const body: CreateSprBody = {
  itemNo: "I-0001",
  vendorNo: "V-0001",
  quantity: "150",
  reason: "",
  needBy: null,
};
const item: ItemToBuy = {
  no: "I-0001",
  description: "Synthetic Monitor 27-inch",
  unitCost: "12.34",
  inventory: "60",
  qtyOnSalesOrder: "5",
  qtyOnPurchOrder: "0",
  cover: {
    state: "unread",
    monthsOfCover: null,
    sold3m: null,
    runRate3m: null,
    runsOutOn: null,
    firstSoldIn: null,
  },
  readAt: new Date("2026-11-09T01:00:00.000Z"),
};
const readNow: StockAtSave = {
  inventory: "60",
  qtyOnSalesOrder: "5",
  qtyOnPurchOrder: "0",
  sold3m: null,
  cover: "unread",
  readAt: item.readAt,
};

/** The service over a database that holds one draft, or none. */
function build(
  told: {
    readonly item?: ItemToBuy | null;
    readonly vendor?: KnownVendor | null;
    readonly stored?: SprDraft;
    /** What another person's save left there just before the guarded write. */
    readonly meanwhile?: SprDraft;
  } = {},
) {
  const steps: string[] = [];
  const saves: { ask: SprAsk; stock: StockAtSave }[] = [];
  const audited: AuditInput[] = [];
  let current = told.stored ?? null;
  let open = false;
  const step = (name: string) => {
    steps.push(`${name} ${open ? "inside" : "outside"}`);
  };
  const guarded = () => {
    if (told.meanwhile) current = told.meanwhile;
    return Promise.resolve(told.meanwhile === undefined);
  };
  const service = new SprDraftsService(
    {
      transaction: async <T>(work: () => Promise<T>): Promise<T> => {
        open = true;
        try {
          return await work();
        } finally {
          open = false;
        }
      },
    } as unknown as Database,
    {
      findByNo: () => Promise.resolve(current),
      insert: ({ stock, ...ask }: SprAsk & { stock: StockAtSave }) => {
        step("insert");
        saves.push({ ask, stock });
        return Promise.resolve();
      },
      update: (
        _no: string,
        _version: number,
        ask: SprAsk,
        stock: StockAtSave,
      ) => {
        step("save");
        saves.push({ ask, stock });
        return guarded();
      },
      markVoid: () => {
        step("void");
        return guarded();
      },
    } as unknown as SprRepository,
    {
      next: () => {
        step("number");
        return Promise.resolve(NO);
      },
    } as unknown as SprNumberAllocator,
    {
      once: (
        _request: unknown,
        _schema: unknown,
        work: (keep: KeepAnswer<unknown>) => Promise<unknown>,
      ) =>
        work(() => {
          step("keep");
          return Promise.resolve();
        }),
    } as unknown as CommandReplayService,
    {
      record: (entry: AuditInput) => {
        step("audit");
        audited.push(entry);
        return Promise.resolve({});
      },
    } as unknown as AuditService,
    {
      find: (no: string) => {
        step(`item ${no}`);
        return Promise.resolve(told.item === undefined ? item : told.item);
      },
    } as unknown as ItemToBuyLookup,
    {
      find: (no: string) => {
        step(`vendor ${no}`);
        return Promise.resolve(
          told.vendor === undefined
            ? { no: "V-0001", name: "Synthetic Vendor Pte Ltd" }
            : told.vendor,
        );
      },
    } as unknown as VendorLookup,
    { one: () => Promise.resolve("the draft") } as unknown as SprsService,
    new FakeClock(),
  );
  return { service, steps, saves, audited };
}

const errorOf = (work: Promise<unknown>): Promise<unknown> =>
  work.then(
    () => null,
    (error: unknown) => error,
  );

describe("starting a draft", () => {
  it("asks master data before its transaction, and does the rest inside", async () => {
    const { service, steps } = build();
    await service.create(body, by, "key-1");
    expect(steps).toEqual([
      "item I-0001 outside",
      "vendor V-0001 outside",
      "number inside",
      "insert inside",
      "keep inside",
      "audit inside",
    ]);
  });

  it("keeps the stock that was read, and why there is no run rate", async () => {
    const { service, saves } = build();
    await service.create(body, by, "key-1");
    expect(saves).toEqual([
      {
        ask: {
          ...body,
          recordNo: NO,
          unitCost: "12.34",
          createdBy: by.user.id,
        },
        stock: readNow,
      },
    ]);
  });

  it.each([
    [
      "an item that nobody knows",
      { item: null },
      "itemNo",
      "No item has this Business Central number.",
    ],
    [
      "an item without a description",
      { item: { ...item, description: " " } },
      "itemNo",
      "This item has no description in Business Central.",
    ],
    [
      "a vendor that nobody knows",
      { vendor: null },
      "vendorNo",
      "No vendor has this Business Central number.",
    ],
    [
      "a vendor without a name",
      { vendor: { no: "V-0001", name: "" } },
      "vendorNo",
      "This vendor has no name in Business Central.",
    ],
  ])("refuses %s at its field", async (_, told, path, message) => {
    const { service, saves } = build(told);
    const error = await errorOf(service.create(body, by, "key-1"));
    expect(error).toBeInstanceOf(ValidationFailedError);
    expect((error as ValidationFailedError).details).toEqual([
      { path, message },
    ]);
    expect(saves).toEqual([]);
  });

  it("names both when neither is known, so a person corrects both at once", async () => {
    const error = await errorOf(
      build({ item: null, vendor: null }).service.create(body, by, "key-1"),
    );
    expect(
      (error as ValidationFailedError).details?.map(({ path }) => path),
    ).toEqual(["itemNo", "vendorNo"]);
  });
});

describe("changing a draft", () => {
  it("asks master data before its transaction, and saves and audits inside one", async () => {
    const changed = build({ stored: storedDraft() });
    await changed.service.update(NO, { version: 1, quantity: "20" }, by);
    expect(changed.steps).toEqual([
      "item I-0001 outside",
      "vendor V-0001 outside",
      "save inside",
      "audit inside",
    ]);
    const given = build({ stored: storedDraft() });
    await given.service.voidDraft(NO, { version: 1, reason: "Twice" }, by);
    expect(given.steps).toEqual(["void inside", "audit inside"]);
  });

  it("looks up what the draft will have once it is saved: what is sent, and else what it had", async () => {
    const ofAnother = () =>
      build({ stored: storedDraft({ itemNo: "I-0007", vendorNo: "V-0009" }) });
    const neither = ofAnother();
    await neither.service.update(NO, { version: 1, quantity: "20" }, by);
    const both = ofAnother();
    await both.service.update(
      NO,
      { version: 1, itemNo: "I-0001", vendorNo: "V-0001" },
      by,
    );
    expect([neither, both].map(({ steps }) => steps.slice(0, 2))).toEqual([
      ["item I-0007 outside", "vendor V-0009 outside"],
      ["item I-0001 outside", "vendor V-0001 outside"],
    ]);
  });

  it("is refused once Business Central has the vendor no more, whatever else it changes", async () => {
    const { service, saves } = build({ stored: storedDraft(), vendor: null });
    const error = await errorOf(
      service.update(NO, { version: 1, reason: "Two months left" }, by),
    );
    expect((error as ValidationFailedError).details).toEqual([
      {
        path: "vendorNo",
        message: "No vendor has this Business Central number.",
      },
    ]);
    expect(saves).toEqual([]);
  });

  it("reads the stock again at every save, and keeps that one", async () => {
    const stored = storedDraft();
    const { service, saves, audited } = build({ stored });
    await service.update(NO, { version: 1, reason: "Two months left" }, by);
    expect(stored.stored.stock.inventory).toBe("84");
    expect(saves.map(({ stock }) => stock)).toEqual([readNow]);
    expect(audited.map(({ changes }) => changes)).toEqual([
      { fields: ["reason"], version: { from: 1, to: 2 } },
    ]);
  });
});

const stale = "This SPR was changed by someone else. Reload it to see it.";
const gone =
  "SPR SPR-20261108-0001 is void, so it cannot be changed. Only a draft can.";

describe.each([
  [
    "a change",
    (service: SprDraftsService, version: number) =>
      service.update(NO, { version, quantity: "20" }, by),
  ],
  [
    "giving it up",
    (service: SprDraftsService, version: number) =>
      service.voidDraft(NO, { version, reason: "Ordered twice" }, by),
  ],
])("%s of a draft that somebody else was faster with", (_, write) => {
  it.each([
    ["saved it", storedDraft({ version: 2 }), stale],
    ["gave it up", storedDraft({ version: 2, captureState: "void" }), gone],
  ])(
    "says so when they %s before it was read, and when they did in that moment",
    async (_did, theirs, message) => {
      for (const told of [
        { stored: theirs },
        { stored: storedDraft(), meanwhile: theirs },
      ]) {
        const { service, audited } = build(told);
        expect(await errorOf(write(service, 1))).toEqual(
          new ConflictError(message),
        );
        // What did not happen is in no audit trail.
        expect(audited).toEqual([]);
      }
    },
  );
});

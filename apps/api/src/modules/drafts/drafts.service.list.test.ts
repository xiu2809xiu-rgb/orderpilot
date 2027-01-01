import "reflect-metadata";
import { describe, expect, it, vi } from "vitest";
import { DraftAccess } from "./draft-access.js";
import type { DraftAiService } from "./draft-ai.service.js";
import type { DraftAuditor } from "./draft-auditor.js";
import type { DraftCaller } from "./draft-caller.js";
import type { DraftOrderReader } from "./draft-order.reader.js";
import type { DraftRepository, StoredDraft } from "./draft.repository.js";
import { DraftsService } from "./drafts.service.js";
import type { ShortItem } from "./domain/revision-request.js";
import { DraftViews } from "./draft-views.js";
import type { Database } from "../../database/database.js";
import type { UserRepository } from "../../users/user.repository.js";

const caller: DraftCaller = {
  userId: "u-1",
  role: "SUPPORT",
  requestId: "req-1",
  ip: null,
};

const row = (id: string, subjectNo: string): StoredDraft =>
  ({
    id,
    kind: "CUSTOMER_ORDER_UPDATE",
    subjectType: "ORDER",
    subjectNo,
    customerNo: "C-0001",
    recipient: "c-0001@customers.example.test",
    subject: "Update",
    body: "Hello",
    origin: "PERSON",
    aiProvider: null,
    aiModel: null,
    aiMock: null,
    aiPromptVersion: null,
    aiTraceId: null,
    status: "DRAFT",
    version: 1,
    draftedById: "u-1",
    editedById: null,
    editedAt: null,
    discardedById: null,
    discardedAt: null,
    discardReason: null,
    sentById: null,
    sentAt: null,
    sentDigest: null,
    draftedAt: new Date("2026-12-20T00:00:00Z"),
    createdAt: new Date("2026-12-20T00:00:00Z"),
    updatedAt: new Date("2026-12-20T00:00:00Z"),
  }) as unknown as StoredDraft;

function serviceWith(rows: StoredDraft[], refused: string[]) {
  const open = vi.fn((orderNo: string) =>
    Promise.resolve(
      refused.includes(orderNo) ? null : { orderNo, short: [] as ShortItem[] },
    ),
  );
  const repository = {
    list: vi.fn(() => Promise.resolve({ items: rows, total: rows.length })),
  };
  const namesByIds = vi.fn((ids: readonly string[]) =>
    Promise.resolve(new Map(ids.map((id) => [id, `Person ${id}`]))),
  );
  const orders = { open } as unknown as DraftOrderReader;
  const auditor = {} as unknown as DraftAuditor;
  const service = new DraftsService(
    repository as unknown as DraftRepository,
    orders,
    {} as unknown as DraftAiService,
    auditor,
    new DraftAccess(repository as unknown as DraftRepository, orders, auditor),
    new DraftViews({ namesByIds } as unknown as UserRepository),
    {} as unknown as Database,
  );
  return { service, open, namesByIds };
}

describe("DraftsService.list without an order number", () => {
  it("leaves out the drafts of an order the person cannot open, and checks each order once", async () => {
    const rows = [
      row("d-1", "SO-1"),
      row("d-2", "SO-2"),
      row("d-3", "SO-1"),
      row("d-4", "SO-3"),
    ];
    const { service, open } = serviceWith(rows, ["SO-2"]);
    const { items } = await service.list(caller, { page: 1, pageSize: 20 });
    expect(items.map((d) => d.id)).toEqual(["d-1", "d-3", "d-4"]);
    expect(open).toHaveBeenCalledTimes(3);
  });

  it("holds each request against the quantities of its own order", async () => {
    const line = "Dock (I-1): you ordered 10, we can supply 6";
    const rows = ["SO-1", "SO-2"].map((orderNo, n) => ({
      ...row(`d-${String(n)}`, orderNo),
      kind: "CUSTOMER_REVISE_PO" as const,
      body: `- ${line}`,
    }));
    const { service, open } = serviceWith(rows, []);
    const dock = { itemNo: "I-1", description: "Dock", ordered: "10" };
    open.mockImplementation((orderNo) =>
      Promise.resolve({
        orderNo,
        short: [{ ...dock, available: orderNo === "SO-1" ? "6" : "8" }],
      }),
    );
    const { items } = await service.list(caller, { page: 1, pageSize: 20 });
    expect(items.map((draft) => draft.quantitiesNow)).toEqual([
      null,
      [line.replace("6", "8")],
    ]);
  });
});

describe("DraftsService.list and the names of people", () => {
  it("reads the names of a whole page in one query, each person once, for the drafts shown only", async () => {
    const rows = [
      { ...row("d-1", "SO-1"), editedById: "u-2" },
      { ...row("d-2", "SO-2"), draftedById: "u-hidden" },
      { ...row("d-3", "SO-1"), sentById: "u-3", editedById: "u-2" },
    ];
    const { service, namesByIds } = serviceWith(rows, ["SO-2"]);
    const { items } = await service.list(caller, { page: 1, pageSize: 20 });
    expect(namesByIds).toHaveBeenCalledTimes(1);
    expect(namesByIds).toHaveBeenCalledWith(["u-1", "u-2", "u-3"]);
    expect(items.map((d) => d.editedByName)).toEqual([
      "Person u-2",
      "Person u-2",
    ]);
  });
});

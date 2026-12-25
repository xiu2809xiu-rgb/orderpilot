import "reflect-metadata";
import { describe, expect, it, vi } from "vitest";
import { DraftAccess } from "./draft-access.js";
import type { DraftAiService } from "./draft-ai.service.js";
import type { DraftAuditor } from "./draft-auditor.js";
import type { DraftCaller } from "./draft-caller.js";
import type { DraftOrderReader } from "./draft-order.reader.js";
import type { DraftRepository, StoredDraft } from "./draft.repository.js";
import { DraftsService } from "./drafts.service.js";
import type { Database } from "../../database/database.js";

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
  const canOpen = vi.fn((orderNo: string) =>
    Promise.resolve(!refused.includes(orderNo)),
  );
  const repository = {
    list: vi.fn(() => Promise.resolve({ items: rows, total: rows.length })),
  };
  const orders = { canOpen } as unknown as DraftOrderReader;
  const auditor = {} as unknown as DraftAuditor;
  const service = new DraftsService(
    repository as unknown as DraftRepository,
    orders,
    {} as unknown as DraftAiService,
    auditor,
    new DraftAccess(repository as unknown as DraftRepository, orders, auditor),
    {} as unknown as Database,
  );
  return { service, canOpen };
}

describe("DraftsService.list without an order number", () => {
  it("leaves out the drafts of an order the person cannot open, and checks each order once", async () => {
    const rows = [
      row("d-1", "SO-1"),
      row("d-2", "SO-2"),
      row("d-3", "SO-1"),
      row("d-4", "SO-3"),
    ];
    const { service, canOpen } = serviceWith(rows, ["SO-2"]);
    const { items } = await service.list(caller, { page: 1, pageSize: 20 });
    expect(items.map((d) => d.id)).toEqual(["d-1", "d-3", "d-4"]);
    expect(canOpen).toHaveBeenCalledTimes(3);
  });
});

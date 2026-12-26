import type { Role } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import type { AuthUser } from "../../auth/auth-context.js";
import type { AuditService } from "../../audit/audit.service.js";
import type { Database } from "../../database/database.js";
import type { DocumentOrderSource } from "../documents/document-order-source.service.js";
import { AttachRefusedError } from "./domain/order-attach-refusal.js";
import type { OrderAttachmentRepository } from "./order-attachment.repository.js";
import { OrderAttachmentService } from "./order-attachment.service.js";
import type { OrdersService } from "./orders.service.js";
import type { SalesOrderRepository } from "./sales-order.repository.js";

const DOC = "0198a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const actor = {
  id: "0198a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c",
  role: "SUPPORT" as Role,
  displayName: "Synthetic Support",
} as unknown as AuthUser;
const caller = { actor, ip: null, traceId: "t", demo: true, sessionId: "s" };

function build(state: "DRAFT" | "VOID" | null, orderNo: string | null = null) {
  const steps: string[] = [];
  const audits: { action: string; changes: unknown }[] = [];
  const service = new OrderAttachmentService(
    {
      transaction: async <T>(work: () => Promise<T>) => {
        steps.push("begin");
        return work();
      },
    } as unknown as Database,
    {
      lockOrder: () => {
        steps.push("order-lock");
        return Promise.resolve(state);
      },
      findByDocument: () => Promise.resolve(null),
      countOf: () => Promise.resolve(0),
      insert: () => {
        steps.push("insert");
        return Promise.resolve({
          id: DOC,
          orderNo: "SO-1",
          documentId: DOC,
          attachedById: actor.id,
          attachedAt: new Date("2026-12-24T00:00:00Z"),
        });
      },
    } as unknown as OrderAttachmentRepository,
    { findByNo: () => Promise.resolve({}) } as unknown as SalesOrderRepository,
    {
      claimForOrder: () => {
        steps.push("document-lock");
        return Promise.resolve({ orderNo });
      },
      fileAttached: () => {
        steps.push("filing");
        return Promise.resolve();
      },
      describeAttached: () =>
        Promise.resolve({ state: "uploaded", mine: true, fileName: "a.pdf" }),
    } as unknown as DocumentOrderSource,
    {} as unknown as OrdersService,
    {
      record: (event: { action: string; changes: unknown }) => {
        steps.push(`audit:${event.action}`);
        audits.push(event);
        return Promise.resolve({});
      },
    } as unknown as AuditService,
  );
  return { service, steps, audits };
}

describe("OrderAttachmentService", () => {
  it("takes the document's lock, then the order's, then writes, then audits", async () => {
    const { service, steps } = build("DRAFT");
    await service.attach("SO-1", { documentId: DOC }, caller);
    expect(steps).toEqual([
      "begin",
      "document-lock",
      "order-lock",
      "insert",
      "filing",
      "audit:order.attachment-added",
    ]);
  });

  it("refuses a source document and writes nothing", async () => {
    const { service, steps } = build("DRAFT", "SO-9");
    await expect(
      service.attach("SO-1", { documentId: DOC }, caller),
    ).rejects.toMatchObject({ reason: "is_source" });
    expect(steps).not.toContain("insert");
  });

  it("refuses a void order with its code, and audits the refusal once with the code only", async () => {
    const { service, audits } = build("VOID");
    await expect(
      service.attach("SO-1", { documentId: DOC }, caller),
    ).rejects.toBeInstanceOf(AttachRefusedError);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      action: "order.attachment.refused",
      changes: { reasonCode: "order_closed", documentId: DOC },
    });
  });
});

describe("AttachRefusedError", () => {
  it("says a missing document is a 404 and the rest 409, in words that name nothing", () => {
    expect(new AttachRefusedError("document_not_found").httpStatus).toBe(404);
    for (const code of [
      "already_attached",
      "is_source",
      "order_closed",
      "too_many",
    ] as const) {
      const error = new AttachRefusedError(code);
      expect(error.httpStatus).toBe(409);
      expect(error.message).not.toMatch(/SO-|\.pdf/);
      expect(error.details).toEqual([{ path: "attachment", message: code }]);
    }
  });
});

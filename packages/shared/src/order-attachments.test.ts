import { describe, expect, it } from "vitest";
import {
  ATTACHMENT_STATES,
  attachDocumentSchema,
  orderAttachmentSchema,
  orderAttachmentsPath,
} from "./order-attachments.js";

describe("the order attachment contract", () => {
  it("takes a document id and nothing else as the body shape", () => {
    expect(
      attachDocumentSchema.safeParse({
        documentId: "0198a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b",
      }).success,
    ).toBe(true);
    expect(attachDocumentSchema.safeParse({ documentId: "x" }).success).toBe(
      false,
    );
    expect(attachDocumentSchema.safeParse({}).success).toBe(false);
  });

  it("adds removed to the six document states", () => {
    expect(ATTACHMENT_STATES).toHaveLength(7);
    expect(ATTACHMENT_STATES).toContain("removed");
  });

  it("holds no person's name in an attachment", () => {
    expect(Object.keys(orderAttachmentSchema.shape).sort()).toEqual([
      "attachedAt",
      "documentId",
      "fileName",
      "id",
      "mine",
      "state",
    ]);
  });

  it("builds the path", () => {
    expect(orderAttachmentsPath("SO-20261108-0001")).toBe(
      "/api/v1/orders/SO-20261108-0001/attachments",
    );
  });
});

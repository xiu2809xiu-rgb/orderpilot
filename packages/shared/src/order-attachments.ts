import { z } from "zod";
import { apiPath } from "./auth-routes.js";
import { documentStateSchema } from "./documents.js";
import { dataEnvelope } from "./envelope.js";

// A file attached to an order (#656, ADR 0099 amendment). The file is uploaded
// through POST /documents first; attaching only links it. The source PO of an
// order made from a document is never an attachment.

/** The body of POST /orders/:orderNo/attachments: the document the person uploaded. */
export const attachDocumentSchema = z.object({ documentId: z.uuid() });
export type AttachDocumentBody = z.infer<typeof attachDocumentSchema>;

/**
 * Why an attach was refused, as a code in `details` (path `attachment`) so a
 * screen words it and never reads the sentence. A document that is gone, not
 * the person's own, or deleted is one code on purpose: it says nothing about
 * what exists.
 */
export const ORDER_ATTACH_REFUSALS = [
  "document_not_found",
  "already_attached",
  "is_source",
  "order_closed",
  "too_many",
] as const;

/** The most files one order holds, so its list stays one short page. */
export const ORDER_ATTACHMENTS_MAX = 20;
export const orderAttachRefusalSchema = z.enum(ORDER_ATTACH_REFUSALS);
export type OrderAttachRefusal = z.infer<typeof orderAttachRefusalSchema>;

/** The path of a refusal's code in the error's `details`. */
export const ATTACHMENT_REFUSAL_PATH = "attachment";

/** A document's state as an order's list shows it: the document states, or removed once it was deleted. */
export const ATTACHMENT_STATES = [
  ...documentStateSchema.options,
  "removed",
] as const;
export const attachmentStateSchema = z.enum(ATTACHMENT_STATES);
export type AttachmentState = z.infer<typeof attachmentStateSchema>;

/**
 * One attached file. `documentId` and `fileName` are the uploader's own only:
 * anyone else who reads the order learns that a file is attached, and its
 * state, and nothing else. No person is named.
 */
export const orderAttachmentSchema = z.object({
  id: z.uuid(),
  attachedAt: z.iso.datetime(),
  state: attachmentStateSchema,
  mine: z.boolean(),
  documentId: z.uuid().nullable(),
  fileName: z.string().nullable(),
});
export type OrderAttachment = z.infer<typeof orderAttachmentSchema>;

export const orderAttachmentListResponseSchema = dataEnvelope(
  z.array(orderAttachmentSchema),
);
export const orderAttachmentResponseSchema = dataEnvelope(
  orderAttachmentSchema,
);

/** The path of an order's attachments: /api/v1/orders/<orderNo>/attachments. */
export function orderAttachmentsPath(orderNo: string): string {
  return apiPath(`/orders/${orderNo}/attachments`);
}

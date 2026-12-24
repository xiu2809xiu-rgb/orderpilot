import { aiProviderSettingSchema, type Draft } from "@orderpilot/shared";
import type { StoredDraft } from "./draft.repository.js";

const iso = (date: Date | null): string | null =>
  date === null ? null : date.toISOString();

/**
 * A stored row as the contract states it. The AI block is built only when the
 * row says the AI wrote it, and the provider name is read back through the
 * contract's own list, so a stored value that is not one fails loudly.
 */
export function draftOf(row: StoredDraft): Draft {
  const ai =
    row.origin === "AI" &&
    row.aiProvider !== null &&
    row.aiModel !== null &&
    row.aiMock !== null &&
    row.aiPromptVersion !== null &&
    row.aiTraceId !== null
      ? {
          provider: aiProviderSettingSchema.parse(row.aiProvider),
          model: row.aiModel,
          mock: row.aiMock,
          promptVersion: row.aiPromptVersion,
          traceId: row.aiTraceId,
        }
      : null;
  return {
    id: row.id,
    kind: row.kind,
    subjectType: row.subjectType,
    subjectNo: row.subjectNo,
    customerNo: row.customerNo,
    recipient: row.recipient,
    subject: row.subject,
    body: row.body,
    origin: row.origin,
    ai,
    status: row.status,
    version: row.version,
    draftedById: row.draftedById,
    draftedAt: row.draftedAt.toISOString(),
    editedById: row.editedById,
    editedAt: iso(row.editedAt),
    discardedById: row.discardedById,
    discardedAt: iso(row.discardedAt),
    discardReason: row.discardReason,
    sentById: row.sentById,
    sentAt: iso(row.sentAt),
    sentMessageId: row.sentMessageId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

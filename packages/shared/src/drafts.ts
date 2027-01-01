// The contract of the draft routes (P-87, ADR 0104): a message to a customer
// that a person writes, or that the AI drafts and a person then reads and
// edits. A draft is a record. The one route that sends it carries only the
// version the person saw (draftSendSchema): the text, the recipient and the
// sender are read from the stored row, never from the request.

import { z } from "zod";
import { dataEnvelope, pageMetaSchema, pageQuerySchema } from "./envelope.js";
import { aiProviderSettingSchema } from "./ai.js";

/** What a draft is about. Only ORDER has kinds today; SPR is named so a later story adds its kinds. */
export const DRAFT_SUBJECT_TYPES = ["ORDER", "SPR"] as const;
export const draftSubjectTypeSchema = z.enum(DRAFT_SUBJECT_TYPES);
export type DraftSubjectType = z.infer<typeof draftSubjectTypeSchema>;

/**
 * The messages OrderPilot drafts for a person, each for one subject type:
 * the status and expected ship date for the customer, and the request to
 * revise a PO to the available quantity (sales step 2 of the brief).
 */
export const DRAFT_KINDS = [
  "CUSTOMER_ORDER_UPDATE",
  "CUSTOMER_REVISE_PO",
] as const;
export const draftKindSchema = z.enum(DRAFT_KINDS);
export type DraftKind = z.infer<typeof draftKindSchema>;

/** "Edited" is not a status: the version says how often it changed. */
export const DRAFT_STATUSES = ["DRAFT", "SENT", "DISCARDED"] as const;
export const draftStatusSchema = z.enum(DRAFT_STATUSES);
export type DraftStatus = z.infer<typeof draftStatusSchema>;

/** Where the first text came from. It stays AI after a person edits it. */
export const DRAFT_ORIGINS = ["PERSON", "AI"] as const;
export const draftOriginSchema = z.enum(DRAFT_ORIGINS);
export type DraftOrigin = z.infer<typeof draftOriginSchema>;

export const DRAFT_SUBJECT_MAX_LENGTH = 150;
export const DRAFT_BODY_MAX_LENGTH = 4000;
/** What the AI is asked for: shorter than a person may write. */
export const DRAFT_AI_BODY_MAX_LENGTH = 2000;
export const DRAFT_RECIPIENT_MAX_LENGTH = 254;
export const DRAFT_REASON_MAX_LENGTH = 200;
/** Open drafts for one order: the AI cannot flood a card. */
export const DRAFT_OPEN_LIMIT = 5;

// A line break in a subject would add a header to a mail. These are literal
// patterns on purpose: a character class of the control characters in question.
const NO_LINE_BREAK = /^[^\r\n\0]*$/;
const NO_NUL = /^[^\0]*$/;

export const draftSubjectLineSchema = z
  .string()
  .min(1)
  .max(DRAFT_SUBJECT_MAX_LENGTH)
  .regex(NO_LINE_BREAK, "A subject is one line.");
export const draftBodySchema = z
  .string()
  .min(1)
  .max(DRAFT_BODY_MAX_LENGTH)
  .regex(NO_NUL, "The text holds a character that is not allowed.");
/** Shape only. Which addresses are allowed is the server's rule (ADR 0104). */
export const draftRecipientInputSchema = z
  .string()
  .min(1)
  .max(DRAFT_RECIPIENT_MAX_LENGTH);

export const draftParamsSchema = z.object({ id: z.uuid() });

export const draftListQuerySchema = pageQuerySchema.extend({
  subjectType: draftSubjectTypeSchema.optional(),
  subjectNo: z.string().min(1).max(60).optional(),
  status: draftStatusSchema.optional(),
});
export type DraftListQuery = z.infer<typeof draftListQuerySchema>;

export const DRAFT_MODES = ["ai", "blank"] as const;
export const draftModeSchema = z.enum(DRAFT_MODES);
export type DraftMode = z.infer<typeof draftModeSchema>;

/** Strict, so a client cannot slip in a field (the origin, a status) the server decides. */
export const draftCreateSchema = z.strictObject({
  kind: draftKindSchema,
  subjectType: draftSubjectTypeSchema,
  subjectNo: z.string().min(1).max(60),
  mode: draftModeSchema,
  recipient: draftRecipientInputSchema.optional(),
});
export type DraftCreate = z.infer<typeof draftCreateSchema>;

export const draftUpdateSchema = z
  .strictObject({
    /** The version the person saw: a change made on another one is refused. */
    version: z.int().min(1),
    recipient: draftRecipientInputSchema.optional(),
    subject: draftSubjectLineSchema.optional(),
    body: draftBodySchema.optional(),
  })
  .refine(
    (value) =>
      value.recipient !== undefined ||
      value.subject !== undefined ||
      value.body !== undefined,
    "Change at least one of the recipient, the subject and the text.",
  );
export type DraftUpdate = z.infer<typeof draftUpdateSchema>;

/** Strict: what is sent is the stored text at this version, so the request can carry nothing else. */
export const draftSendSchema = z.strictObject({ version: z.int().min(1) });
export type DraftSend = z.infer<typeof draftSendSchema>;

export const draftDiscardSchema = z.strictObject({
  version: z.int().min(1),
  reason: z.string().trim().min(1).max(DRAFT_REASON_MAX_LENGTH).optional(),
});
export type DraftDiscard = z.infer<typeof draftDiscardSchema>;

/** Which model wrote the first text, so the app can say "AI draft" and "Mock AI". */
export const draftAiSchema = z.object({
  provider: aiProviderSettingSchema,
  model: z.string().min(1),
  mock: z.boolean(),
  promptVersion: z.string().min(1),
  /** Leads to the usage record of the call, for those who may read AI use. */
  traceId: z.string().min(1),
});
export type DraftAi = z.infer<typeof draftAiSchema>;

export const draftSchema = z.object({
  id: z.uuid(),
  kind: draftKindSchema,
  subjectType: draftSubjectTypeSchema,
  subjectNo: z.string().min(1),
  /** The Business Central number at drafting time; matched on the number, never the name. */
  customerNo: z.string().nullable(),
  recipient: z.string().min(1),
  subject: z.string().min(1),
  body: z.string().min(1),
  origin: draftOriginSchema,
  /**
   * Set when a request for a revised PO gives other quantities than we have
   * today: its lines as they would read now, and an empty list when no item
   * of the order is short by now, as on a cancelled one. Null in every other
   * case. A person decides what to do with it, so nothing is refused for it.
   */
  quantitiesNow: z.array(z.string().min(1)).nullable(),
  ai: draftAiSchema.nullable(),
  status: draftStatusSchema,
  version: z.int().min(1),
  draftedById: z.uuid(),
  /**
   * The display names of the people behind the ids, read when the answer is
   * made. Each is null when nobody did that step, or the account is gone.
   */
  draftedByName: z.string().nullable(),
  draftedAt: z.iso.datetime(),
  editedById: z.uuid().nullable(),
  editedByName: z.string().nullable(),
  editedAt: z.iso.datetime().nullable(),
  discardedById: z.uuid().nullable(),
  discardedByName: z.string().nullable(),
  discardedAt: z.iso.datetime().nullable(),
  discardReason: z.string().nullable(),
  /** Set once, when a person sent it. The sent text is the draft's own text: it cannot change after. */
  sentById: z.uuid().nullable(),
  sentByName: z.string().nullable(),
  sentAt: z.iso.datetime().nullable(),
  sentMessageId: z.string().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Draft = z.infer<typeof draftSchema>;

export const draftResponseSchema = dataEnvelope(draftSchema);
/** The page's numbers, and whether this server can send at all (false: no send button). */
export const draftListMetaSchema = pageMetaSchema.extend({
  sendingEnabled: z.boolean(),
});
export type DraftListMeta = z.infer<typeof draftListMetaSchema>;
export const draftListResponseSchema = z.object({
  data: z.array(draftSchema),
  meta: draftListMetaSchema,
});

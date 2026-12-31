import { z } from "zod";
import { pageEnvelope, pageQuerySchema, dataEnvelope } from "./envelope.js";
import { userRefSchema } from "./identity.js";
import { pictureAiStatusSchema } from "./my-picture.js";

// Profile pictures a person approves (ADR 0069). The browser prepares a small
// square JPEG; the server checks it again, cleans it and keeps it for review.
// Fixed rules refuse a bad file, an AI check (only when the data rule allows
// one) tells the reviewer what it sees, and a person approves or rejects.
// What a person reads of their own picture is in my-picture.ts.

export const PROFILE_PICTURE_LIMITS = {
  /** The largest body the upload route reads. */
  maxBytes: 262_144,
  minSide: 128,
  maxSide: 512,
  uploadsPer24Hours: 10,
  /** A rejected or taken-down file sent again inside this many days is refused. */
  rejectedRepeatDays: 30,
} as const;

export const PICTURE_STATUSES = [
  "PENDING",
  "APPROVED",
  "REJECTED",
  "REMOVED",
] as const;
export const pictureStatusSchema = z.enum(PICTURE_STATUSES);
export type PictureStatus = z.infer<typeof pictureStatusSchema>;

/** The two lists a reviewer opens. */
export const PICTURE_LIST_STATUSES = ["PENDING", "APPROVED"] as const;
export type PictureListStatus = (typeof PICTURE_LIST_STATUSES)[number];

/** What the AI check may name. Anything else it says is dropped. */
export const PICTURE_CONCERNS = [
  "nudity_or_sexual_content",
  "violence_or_gore",
  "hateful_symbol_or_text",
  "offensive_gesture",
  "weapon",
  "drugs_or_alcohol",
  "personal_documents_visible",
  "unusable_image",
  "other",
] as const;
export const pictureConcernSchema = z.enum(PICTURE_CONCERNS);
export type PictureConcern = z.infer<typeof pictureConcernSchema>;

export const PICTURE_REJECTION_REASONS = [
  "not_suitable",
  "offensive",
  "not_clear",
  "not_you",
  "personal_information",
  "other",
] as const;
export const PICTURE_TAKE_DOWN_REASONS = [
  ...PICTURE_REJECTION_REASONS,
  "reported",
] as const;
export const pictureRejectionReasonSchema = z.enum(PICTURE_REJECTION_REASONS);
export const pictureTakeDownReasonSchema = z.enum(PICTURE_TAKE_DOWN_REASONS);
export type PictureRejectionReason = z.infer<
  typeof pictureRejectionReasonSchema
>;
export type PictureTakeDownReason = z.infer<typeof pictureTakeDownReasonSchema>;

/**
 * Why a picture was refused. Sent as `details[0].message` of the one error
 * envelope, with `path: "picture"`, so the web words each in its own English.
 * `too_big` is never sent: a 413 carries no details, and the web derives it
 * from the status. It is the code the audit row holds.
 */
export const PICTURE_REFUSALS = [
  "wrong_type",
  "empty",
  "not_jpeg",
  "damaged",
  "unsupported",
  "not_square",
  "wrong_size",
  "cut_off",
  "too_big",
  "upload_limit",
  "upload_busy",
  "rejected_before",
  "own_picture",
  "already_approved",
  "already_rejected",
  "removed_by_owner",
  "replaced",
  "not_approved",
] as const;
export const pictureRefusalSchema = z.enum(PICTURE_REFUSALS);
export type PictureRefusal = z.infer<typeof pictureRefusalSchema>;

export const PICTURE_NOTE_MAX = 140;

/**
 * True when no character is a control character (a code under 32, or 127).
 * A function and not a regular expression: the lint rule against control
 * characters in a pattern would need a disable comment for the literal.
 */
export function hasNoControlCharacters(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 32 || code === 127) return false;
  }
  return true;
}

export const PICTURE_AI_VERDICTS = [
  "LOOKS_FINE",
  "NEEDS_A_CLOSER_LOOK",
] as const;
export const pictureAiVerdictSchema = z.enum(PICTURE_AI_VERDICTS);
export type PictureAiVerdict = z.infer<typeof pictureAiVerdictSchema>;

/** One picture as a reviewer sees it. The caller's own pictures are never listed. */
export const reviewItemSchema = z.object({
  id: z.uuid(),
  status: pictureStatusSchema,
  createdAt: z.iso.datetime(),
  decidedAt: z.iso.datetime().nullable(),
  width: z.int(),
  byteSize: z.int(),
  owner: userRefSchema,
  ai: z.object({
    status: pictureAiStatusSchema,
    verdict: pictureAiVerdictSchema.nullable(),
    concerns: z.array(pictureConcernSchema),
    note: z.string().nullable(),
    // The rule id, "timeout", "failed" or "mock". The web words it, never prints it.
    why: z.string().nullable(),
  }),
});
export type ReviewItem = z.infer<typeof reviewItemSchema>;
export const reviewItemResponseSchema = dataEnvelope(reviewItemSchema);
export const reviewListResponseSchema = pageEnvelope(reviewItemSchema);

export const pictureListQuerySchema = pageQuerySchema.extend({
  status: z.enum(PICTURE_LIST_STATUSES).default("PENDING"),
});
export type PictureListQuery = z.infer<typeof pictureListQuerySchema>;

/**
 * The body of a rejection or a take-down: a reason from the list and a short
 * note. "other" has no words of its own, so it needs the note.
 */
export function pictureDecisionRequestSchema<
  const Reasons extends readonly [string, ...string[]],
>(reasons: Reasons) {
  return z
    .object({
      reasonCode: z.enum(reasons),
      note: z
        .string()
        .trim()
        .max(PICTURE_NOTE_MAX)
        .refine(hasNoControlCharacters, "The note holds a control character")
        .optional(),
    })
    .superRefine((value, context) => {
      if (value.reasonCode === "other" && !value.note) {
        context.addIssue({
          code: "custom",
          path: ["note"],
          message: "Add a note for another reason",
        });
      }
    });
}
export const pictureRejectRequestSchema = pictureDecisionRequestSchema(
  PICTURE_REJECTION_REASONS,
);
export const pictureTakeDownRequestSchema = pictureDecisionRequestSchema(
  PICTURE_TAKE_DOWN_REASONS,
);
export type PictureRejectRequest = z.infer<typeof pictureRejectRequestSchema>;
export type PictureTakeDownRequest = z.infer<
  typeof pictureTakeDownRequestSchema
>;

import { z } from "zod";
import { dataEnvelope } from "./envelope.js";

// What the signed-in person reads of their own profile pictures (ADR 0069). It
// is apart from profile-pictures.ts, because every page draws the person's
// picture and the rules for sending and reviewing one would all come along into
// the web's first load.

/** What the owner may read about the AI check: whether one looked, never what it said. */
export const PICTURE_AI_STATUSES = [
  "CHECKED",
  "NOT_ALLOWED",
  "NOT_RUN",
] as const;
export const pictureAiStatusSchema = z.enum(PICTURE_AI_STATUSES);
export type PictureAiStatus = z.infer<typeof pictureAiStatusSchema>;

export const pictureAiOwnerSchema = z.object({ status: pictureAiStatusSchema });
export type PictureAiOwner = z.infer<typeof pictureAiOwnerSchema>;

export const PICTURE_NOTICE_KINDS = ["REJECTED", "TAKEN_DOWN"] as const;
export const pictureNoticeKindSchema = z.enum(PICTURE_NOTICE_KINDS);
export type PictureNoticeKind = z.infer<typeof pictureNoticeKindSchema>;

/** The approved picture, the one waiting, the last decision against them, and the cap. */
export const myPictureSchema = z.object({
  approved: z.object({ id: z.uuid(), decidedAt: z.iso.datetime() }).nullable(),
  pending: z
    .object({
      id: z.uuid(),
      createdAt: z.iso.datetime(),
      ai: pictureAiOwnerSchema,
    })
    .nullable(),
  notice: z
    .object({
      kind: pictureNoticeKindSchema,
      reasonCode: z.string().min(1),
      note: z.string().nullable(),
      decidedAt: z.iso.datetime(),
    })
    .nullable(),
  uploads: z.object({ used: z.int().min(0), limit: z.int().min(1) }),
});
export type MyPicture = z.infer<typeof myPictureSchema>;
export const myPictureResponseSchema = dataEnvelope(myPictureSchema);

/** What the web needs to call the two routes it does not generate. */
interface PictureRoute<Req, Res extends z.ZodType> {
  method: "GET" | "PUT";
  path: string;
  /** True when a state-changing call must send the CSRF header. */
  csrf: boolean;
  /** Null: a GET has none, and the upload's body is raw bytes, not JSON. */
  request: Req;
  response: Res;
  /** Set when the body is raw bytes: the one content type the route takes. */
  rawContentType?: "image/jpeg";
}

export const pictureRoutes = {
  mine: {
    method: "GET",
    path: "/profile-pictures/mine",
    csrf: false,
    request: null,
    response: myPictureResponseSchema,
  } satisfies PictureRoute<null, typeof myPictureResponseSchema>,
  upload: {
    method: "PUT",
    path: "/profile-pictures/mine",
    csrf: true,
    request: null,
    response: myPictureResponseSchema,
    rawContentType: "image/jpeg",
  } satisfies PictureRoute<null, typeof myPictureResponseSchema>,
} as const;

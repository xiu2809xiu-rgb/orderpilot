import { z } from "zod";

/** Every error code the API returns. The web app switches on these, never on the message. */
export const ERROR_CODES = [
  "VALIDATION_FAILED",
  "UNAUTHENTICATED",
  "INVALID_CREDENTIALS",
  "SESSION_EXPIRED",
  "REFRESH_REUSED",
  "FORBIDDEN",
  "CSRF_INVALID",
  "DEMO_MODE_DISABLED",
  "NOT_FOUND",
  "CONFLICT",
  "RATE_LIMITED",
  "UPSTREAM_UNAVAILABLE",
  "INTERNAL_ERROR",
  // Two-step sign-in (ADR 0068). Appended: the web derives its status-to-code
  // fallback from this order, so the first code declared for a status wins.
  "TWO_STEP_REQUIRED",
  "TWO_STEP_CHALLENGE_ENDED",
  "TWO_STEP_CODE_INVALID",
  "TWO_STEP_LOCKED",
  "TWO_STEP_SETUP_ENDED",
  "PASSWORD_INCORRECT",
  // P-87 (ADR 0104): a draft the rules refuse. Appended, as the note above says.
  "DRAFT_CONTENT_REFUSED",
  "DRAFT_NOT_AVAILABLE",
  // P-87 step 2 (ADR 0104): sending is switched off here, so pressing again
  // is no use. UPSTREAM_UNAVAILABLE is the other 503 and says "try again".
  "MAIL_DISABLED",
  // The demo went back to its sample data (#731), and the sign-in that asks was
  // from before that. Appended, as the note above says.
  "DEMO_RESET",
] as const;

export const errorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

/** The HTTP status each code is sent with. */
export const ERROR_HTTP_STATUS: Record<ErrorCode, number> = {
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  SESSION_EXPIRED: 401,
  REFRESH_REUSED: 401,
  FORBIDDEN: 403,
  CSRF_INVALID: 403,
  DEMO_MODE_DISABLED: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  UPSTREAM_UNAVAILABLE: 503,
  INTERNAL_ERROR: 500,
  TWO_STEP_REQUIRED: 401,
  TWO_STEP_CHALLENGE_ENDED: 401,
  TWO_STEP_CODE_INVALID: 422,
  TWO_STEP_LOCKED: 429,
  TWO_STEP_SETUP_ENDED: 409,
  PASSWORD_INCORRECT: 422,
  DRAFT_CONTENT_REFUSED: 422,
  DRAFT_NOT_AVAILABLE: 422,
  MAIL_DISABLED: 503,
  DEMO_RESET: 401,
};

/** One problem with one field, listed in `details` for VALIDATION_FAILED. */
export const fieldIssueSchema = z.object({
  path: z.string(),
  message: z.string(),
});
export type FieldIssue = z.infer<typeof fieldIssueSchema>;

/** `{ error: { code, message, details, traceId } }`: the only shape an error takes. */
export const errorEnvelopeSchema = z.object({
  error: z.object({
    code: errorCodeSchema,
    message: z.string(),
    // `null` when there is nothing to add. Never a stack trace.
    details: z.array(fieldIssueSchema).nullable(),
    // The request id. A person quotes it to find the log line.
    traceId: z.string().min(1),
  }),
});
export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;

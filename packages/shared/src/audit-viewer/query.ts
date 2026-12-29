import { z } from "zod";
import { pageQuerySchema } from "../envelope.js";
import { storedRoleSchema } from "../roles.js";

/**
 * An audit event is a refusal when its action ends in one of these. Most are
 * `<what>.refused`, such as `auth.permission.refused`. The document routes
 * name the step too: `document.upload-refused`. A reused refresh token is
 * `auth.refresh.reuse-detected`. The trail is append-only, so a name that is
 * written stays, and another form of it is added here. A test reads the
 * source of the API and fails at a name with "refus" in it that this list does
 * not know (#756).
 */
export const REFUSAL_ACTION_SUFFIXES = [
  ".refused",
  "-refused",
  ".reuse-detected",
] as const;

export function isRefusalAction(action: string): boolean {
  return REFUSAL_ACTION_SUFFIXES.some((suffix) => action.endsWith(suffix));
}

const flagSchema = z
  .enum(["true", "false"])
  .transform((value) => value === "true");

/**
 * What the audit list can be narrowed by. Every filter is optional and they
 * combine with "and". The time range is inclusive at both ends.
 */
export const auditEventQuerySchema = pageQuerySchema
  .extend({
    actorKind: z.enum(["user", "system", "ai"]).optional(),
    actorUserId: z.uuid().optional(),
    // A stored role: an old event can name a retired one (ADR 0058).
    role: storedRoleSchema.optional(),
    /** Matches an action that starts with this text, so "auth." finds every sign-in event. */
    action: z.string().trim().min(1).max(100).optional(),
    entityType: z.string().trim().min(1).max(100).optional(),
    entityId: z.string().trim().min(1).max(200).optional(),
    from: z.iso.datetime().optional(),
    to: z.iso.datetime().optional(),
    refusalsOnly: flagSchema.optional(),
    /** Words in the summary, ignoring case. */
    search: z.string().trim().min(1).max(100).optional(),
    /**
     * Centres the list on this sequence: the events five sequences either
     * side of it, such as where a chain check found a break (F-9).
     */
    around: z.coerce
      .number()
      .int()
      .min(1)
      .max(Number.MAX_SAFE_INTEGER)
      .optional(),
  })
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    error: "The start of the range must not be after its end",
    path: ["from"],
  });
export type AuditEventQuery = z.infer<typeof auditEventQuerySchema>;

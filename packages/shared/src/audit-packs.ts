import { z } from "zod";
import { dataEnvelope } from "./envelope.js";
import { navisionNoSchema } from "./master-data.js";
import { orderNoSchema } from "./workflows/common.js";

// An audit pack (P-94, ADR 0131): the papers of an order, a customer, a vendor
// or a month in one ZIP file, with an index that says what each one is, when it
// came in and who checked it.

export const AUDIT_PACK_SCOPES = [
  "order",
  "customer",
  "vendor",
  "month",
] as const;
export const auditPackScopeKindSchema = z.enum(AUDIT_PACK_SCOPES);
export type AuditPackScopeKind = z.infer<typeof auditPackScopeKindSchema>;

/** A calendar month in Singapore, such as 2026-12. */
export const auditPackMonthSchema = z
  .string()
  .regex(/^20\d{2}-(0[1-9]|1[0-2])$/);

const FORM_OF: Readonly<Record<AuditPackScopeKind, z.ZodType<string>>> = {
  order: orderNoSchema,
  customer: navisionNoSchema,
  vendor: navisionNoSchema,
  month: auditPackMonthSchema,
};

const WRONG_FORM: Readonly<Record<AuditPackScopeKind, string>> = {
  order: "An order number, such as SO-0001",
  customer: "A customer number, such as C-0001",
  vendor: "A vendor number, such as V-0001",
  month: "A month, such as 2026-12",
};

/**
 * What a pack is about. The query that asks what would be in it and the
 * request that makes it have this one shape, so they cannot mean two things.
 */
export const auditPackScopeSchema = z
  .object({
    kind: auditPackScopeKindSchema,
    /** A Business Central number, an order's number, or a month. Never a name. */
    value: z.string().trim().min(1).max(30),
  })
  .superRefine(({ kind, value }, issues) => {
    if (FORM_OF[kind].safeParse(value).success) return;
    issues.addIssue({
      code: "custom",
      path: ["value"],
      message: WRONG_FORM[kind],
    });
  });
export type AuditPackScope = z.infer<typeof auditPackScopeSchema>;

/** Why a paper stands in the index while its file is not in the pack. */
export const AUDIT_PACK_LEFT_OUT = [
  /** It came in, and no file of it is kept here. */
  "NO_FILE",
  /** It was stored under another sign-in: every demo visitor has one, and staff read none of theirs. */
  "OTHER_SIGN_IN",
  /** It shows prices, and the role that asks sees none. */
  "PRICES",
  /** It is a colleague's and may show a vendor's bank account, which the role that asks does not see. */
  "BANK_DETAILS",
  /** The file is still being read, or may not be shown. */
  "NOT_READ",
  /** The stored file is gone, or is no longer the one that came in. */
  "DAMAGED",
] as const;
export const auditPackLeftOutSchema = z.enum(AUDIT_PACK_LEFT_OUT);
export type AuditPackLeftOut = z.infer<typeof auditPackLeftOutSchema>;

/** Whether a pack can be made: there is something to put in it, and not more than one holds. */
export const AUDIT_PACK_STATES = ["ready", "empty", "too_large"] as const;
export const auditPackStateSchema = z.enum(AUDIT_PACK_STATES);
export type AuditPackState = z.infer<typeof auditPackStateSchema>;

/** What a pack would hold if it were made now. */
export const auditPackContentsSchema = z.object({
  scope: auditPackScopeSchema,
  /** The scope in words, such as "December 2026" or a company's name with its number. */
  title: z.string().min(1),
  orders: z.int().min(0),
  /** The papers whose file goes in. The index is not counted. */
  files: z.int().min(0),
  /** The papers that only the index names, by reason. Empty when every one has its file. */
  leftOut: z.array(
    z.object({ why: auditPackLeftOutSchema, papers: z.int().min(1) }),
  ),
  state: auditPackStateSchema,
});
export type AuditPackContents = z.infer<typeof auditPackContentsSchema>;

export const auditPackContentsResponseSchema = dataEnvelope(
  auditPackContentsSchema,
);

/** Where a pack is made. What it would hold is asked one level below, at `/contents`. */
export const AUDIT_PACKS_PATH = "/audit-packs";

/** The media type of a pack. */
export const AUDIT_PACK_MEDIA_TYPE = "application/zip";

/** The name a pack is saved under. The scope's value holds letters, digits and hyphens only. */
export function auditPackFileName({ value }: AuditPackScope): string {
  return `audit-pack-${value}.zip`;
}

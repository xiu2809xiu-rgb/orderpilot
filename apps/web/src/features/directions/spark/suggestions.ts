import type { HelpTopicId, Role, Session } from "@orderpilot/shared";
import { hasPermission } from "@/stores/session";

/**
 * One thing that each role does itself, to show that Spark also knows how
 * something is done. It names the page of the help guide that the question
 * finds, and a test asks the guide.
 */
export const HOW_TO = {
  SYSTEM_ADMIN: "disable-user",
  PRODUCT_MANAGER: "raise-spr",
  APPROVER: "decide-spr",
  SUPPORT: "upload-document",
  WAREHOUSE: "pack-order",
  FINANCE: "confirm-payment",
  LOGISTICS: "shipping-documents",
  MANAGEMENT: "kpis",
  AUDITOR: "audit-log",
} as const satisfies Readonly<Record<Role, HelpTopicId>>;

/** A question Spark can really be asked here. Its words are in the locale file under `empty.<id>`. */
export type SuggestionId =
  "stock" | "waiting" | "uploads" | "open" | `howTo.${(typeof HOW_TO)[Role]}`;

/**
 * The questions offered to a person. All but one need the orders, so a role that
 * may not read orders is not offered them: they would only be refused. The last
 * one shows that Spark finds a person's own uploads, or that it opens a page to
 * a person who has none. A sales question is not offered until Spark has a tool
 * for sales (it would be answered with what Spark cannot do).
 */
export function suggestionsFor(
  session: Session | null,
  mayUpload: boolean,
): readonly SuggestionId[] {
  if (session === null) return [];
  const howTo = `howTo.${HOW_TO[session.user.role]}` as const;
  return hasPermission(session, "orders.read")
    ? ["stock", "waiting", howTo, mayUpload ? "uploads" : "open"]
    : [howTo];
}

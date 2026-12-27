import { asksToBePaid, type ClassifiedDocumentType } from "@orderpilot/shared";
import type { QueryClient } from "@tanstack/react-query";
import { getDocumentPayeeReadQueryKey } from "@/lib/api/generated/endpoints/documents/documents";
import type {
  DocumentPayeeRead200,
  DocumentPayeeRead200Data,
} from "@/lib/api/generated/model";
import type { PayeeProgress } from "./reviewState";

export type Payee = DocumentPayeeRead200Data;
export type PayeeDetail = Payee["details"][number];

/** The control a decision leaves behind, and the one a refusal of "our own" goes back to. */
export const PAYEE_CHANGE_ID = "document-payee-change";
export const PAYEE_OWN_ID = "document-payee-own";

/**
 * What the card shows or asks:
 *
 * - `ours`: the page itself says that Spectra gets paid, and nobody has to answer;
 * - `ask`: whose proforma invoice it is;
 * - `vendor`: it is clearly a vendor's: which one, and into which account;
 * - `decided`: a person's answer, which still holds.
 */
export type PayeeStage = "ours" | "ask" | "vendor" | "decided";

/** An answer "our own" that can no longer be true (the customer was corrected to Spectra) is asked again. */
export function payeeStageOf(payee: Payee): PayeeStage {
  if (payee.left) return payee.suggested === "VENDOR" ? "vendor" : "ask";
  return payee.decision === null ? "ours" : "decided";
}

/**
 * What the review counts. A question still on its way counts as left, so that
 * nothing says "everything is decided" before that is known. One that could not
 * be asked is not counted: the card says so, and the server has the last word.
 */
export function payeeProgressOf(
  type: ClassifiedDocumentType | null,
  payee: Payee | undefined,
  failed: boolean,
): PayeeProgress {
  if (!asksToBePaid(type)) return null;
  if (payee === undefined) return failed ? null : "left";
  if (payee.left) return "left";
  return payee.decision === null ? null : "decided";
}

/** The same from what the page holds at this moment, for a decision that was just answered. */
export function payeeProgressIn(
  client: QueryClient,
  documentId: string,
  type: ClassifiedDocumentType | null,
): PayeeProgress {
  const state = client.getQueryState<DocumentPayeeRead200>(
    getDocumentPayeeReadQueryKey(documentId),
  );
  return payeeProgressOf(type, state?.data?.data, state?.status === "error");
}

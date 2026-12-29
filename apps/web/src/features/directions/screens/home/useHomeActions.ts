import { useUploadEntry } from "@/app/shell/demoParts";
import { hasPermission, useSessionStore } from "@/stores/session";
import { useHomeAccess } from "./homeAccess";

/**
 * Which buttons Home draws for the session, and which of them is the filled
 * one. Upload a PO leads wherever it is drawn: the product's pitch is that the
 * AI reads the PO. It is drawn only in a demo session or a development build
 * (ADR 0054, decision 6), so outside one a role that may upload has New order
 * lead instead. A role that never uploads has no filled button here, and the
 * task in hand has it.
 */
export function useHomeActions() {
  const create = useHomeAccess().create;
  const upload = useUploadEntry();
  const uploads = useSessionStore((state) =>
    hasPermission(state.session, "documents.upload"),
  );
  const newOrderLeads = create && uploads && !upload;
  return { create, upload, newOrderLeads, filled: upload || newOrderLeads };
}

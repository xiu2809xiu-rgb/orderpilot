import { useTranslation } from "react-i18next";
import type { ClassifiedDocumentType } from "@orderpilot/shared";
import type { FoundField } from "./foundFields";

/**
 * Says why a kind of document shows less than a customer PO does, so that a
 * missing price is not taken for a fault: a packing list prints no prices, and
 * a proforma invoice with a total but no amount due now says so. Nothing is
 * shown when there is nothing to explain. The proforma invoice branch waits:
 * no PI is read until its reader is switched on (A-2, ADR 0096), and its words
 * and test are here so that the switch changes only the list.
 */
export function ReadAsNote({
  type,
  fields,
}: {
  /** The type the fields were read as. */
  type: ClassifiedDocumentType;
  fields: readonly FoundField[];
}) {
  const { t } = useTranslation("directions-intake");
  const keys = new Set(fields.map((field) => field.key));
  const words =
    type === "PACKING_LIST"
      ? t("found.readAs.packing")
      : type === "PROFORMA_INVOICE" &&
          keys.has("total") &&
          !keys.has("amountDue") &&
          !keys.has("balanceDue")
        ? t("found.readAs.noDue")
        : null;
  if (words === null) return null;
  return <p className="fs-14 mb-3 text-muted-foreground">{words}</p>;
}

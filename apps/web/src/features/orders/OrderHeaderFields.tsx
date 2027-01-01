import { useTranslation } from "react-i18next";
import {
  DateField,
  FormGrid,
  LookupField,
  NumberField,
  TextField,
} from "@/components/form";
import type { OrderForm } from "./orderFormValues";
import { searchCustomers } from "./orderSearches";

/**
 * What a form does not let a person type: nothing, the PO number of the
 * confirmed PO it was made from, or both the customer and the number of the
 * order that a PO revises.
 */
export type FixedFields = "none" | "po" | "order";

/**
 * The order's header: the customer by search (its Business Central number is what is
 * saved), the customer's PO number, the dates and the prepayment. The currency
 * is the server's, USD, and only shown. A read-only order locks every field.
 */
export function OrderHeaderFields({
  form,
  readOnly,
  fixed = "none",
}: {
  form: OrderForm;
  readOnly: boolean;
  fixed?: FixedFields;
}) {
  const { t } = useTranslation("orders");
  const common = { control: form.control, readOnly };
  // What nobody can type here is not asked for: no asterisks, no entry hints.
  const needed = (locked = false) =>
    readOnly || locked ? {} : { required: true as const };
  const hint = (key: string) => (readOnly ? {} : { hint: t(key) });
  const revises = fixed === "order";
  return (
    <FormGrid>
      <LookupField
        {...common}
        name="customer"
        label={t("form.fields.customer")}
        {...(revises ? {} : hint("form.fields.customerHint"))}
        search={searchCustomers}
        {...needed(revises)}
        readOnly={readOnly || revises}
        className="sm:col-span-2"
      />
      <TextField
        {...common}
        name="externalDocumentNo"
        label={t("form.fields.externalDocumentNo")}
        {...(fixed === "po"
          ? { hint: t("form.fields.externalDocumentNoLocked") }
          : hint(
              revises
                ? "form.fields.externalDocumentNoKept"
                : "form.fields.externalDocumentNoHint",
            ))}
        {...needed(fixed !== "none")}
        readOnly={readOnly || fixed !== "none"}
        code
      />
      <DateField
        {...common}
        name="orderDate"
        label={t("form.fields.orderDate")}
        {...needed()}
      />
      <DateField
        {...common}
        name="shipmentDate"
        label={t("form.fields.shipmentDate")}
      />
      <NumberField
        {...common}
        name="prepaymentPercent"
        label={t("form.fields.prepaymentPercent")}
        unit={t("form.fields.percentUnit")}
        scale={2}
        {...needed()}
      />
      <TextField
        control={form.control}
        name="currency"
        label={t("form.fields.currency")}
        readOnly
        code
      />
    </FormGrid>
  );
}

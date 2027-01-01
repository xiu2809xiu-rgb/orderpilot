import type { SalesOrderDetail } from "@orderpilot/shared";
import { useCallback, useState } from "react";
import { NOT_SAVED } from "@/components/form";
import { formKey } from "./formKey";
import type { OrderNotice } from "./OrderNotices";
import type { OrderFormOutput } from "./orderFormSchema";
import { toCreateBody, type OrderForm } from "./orderFormValues";

/**
 * The one button of a revised PO's form: it takes the checked values as the PO
 * to compare with the order, and saves nothing, so the form stays as it was
 * typed. What it leaves is what a refused create leaves behind, the order and
 * the whole PO, which is what the panel of differences opens on.
 */
export function useCompareRevised(options: {
  form: OrderForm;
  record: SalesOrderDetail;
  priceMasked: boolean;
}): {
  notice: OrderNotice | null;
  onSave: (values: OrderFormOutput) => Promise<typeof NOT_SAVED>;
} {
  const { form, record, priceMasked } = options;
  const { orderNo, customerNo, externalDocumentNo } = record;
  const [notice, setNotice] = useState<OrderNotice | null>(null);
  const onSave = useCallback(
    (values: OrderFormOutput) => {
      setNotice({
        kind: "duplicate",
        orderNo,
        customerNo,
        po: externalDocumentNo,
        fromCreate: true,
        body: toCreateBody(values, priceMasked),
        formKey: formKey(form.getValues()),
      });
      return Promise.resolve<typeof NOT_SAVED>(NOT_SAVED);
    },
    [customerNo, externalDocumentNo, form, orderNo, priceMasked],
  );
  return { notice, onSave };
}

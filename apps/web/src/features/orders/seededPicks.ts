import { useWatch } from "react-hook-form";
import type { OrderForm } from "./orderFormValues";

interface Pick {
  number: string;
  name: string;
}

/** Sets the customer as the lookup's own pick does, so the field validates and the form counts as changed. */
export function pickCustomer(form: OrderForm, customer: Pick): void {
  form.setValue("customer", customer, {
    shouldDirty: true,
    shouldValidate: true,
  });
}

/**
 * Sets one line's item as the grid's pick does: the old item's unit, stock and
 * last price go, and the availability poll writes the new item's. The line's
 * description is the item's own, so it is cleared as the grid clears it.
 */
export function pickItem(form: OrderForm, index: number, item: Pick): void {
  const at = `lines.${String(index)}` as `lines.${number}`;
  form.setValue(`${at}.item`, item, {
    shouldDirty: true,
    shouldValidate: true,
  });
  form.setValue(`${at}.description`, "", { shouldDirty: true });
  form.setValue(`${at}.unit`, "", { shouldDirty: true });
  form.setValue(`${at}.availableStock`, null, { shouldDirty: true });
  form.setValue(`${at}.lastPrice`, null, { shouldDirty: true });
}

/**
 * Where a PO line's row is in the form now, found by its name: the person may
 * have removed it or moved it, and a button must never write into another row.
 */
export function useRowOf(
  form: OrderForm,
  lineId: string,
): { row: number; itemNo: string | undefined } {
  const lines = useWatch({ control: form.control, name: "lines" });
  const row = lines.findIndex((line) => line.lineId === lineId);
  return { row, itemNo: lines[row]?.item?.number };
}

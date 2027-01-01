import { useQueryClient } from "@tanstack/react-query";
import { FileDiff } from "lucide-react";
import { useMemo, useState } from "react";
import { useFormState } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { DocumentForm, type DocumentAction } from "@/components/document-form";
import { useZodForm } from "@/components/form";
import { orderHref } from "@/features/directions/screens/home/homeLinks";
import { buttonNamed } from "./buttonNamed";
import { withKnownFacts } from "./lineFacts";
import { OrderHeaderFields } from "./OrderHeaderFields";
import { OrderLines } from "./OrderLines";
import {
  makeOrderFormSchema,
  type OrderFormInput,
  type OrderFormOutput,
} from "./orderFormSchema";
import { fromDetail, withoutBlankTail } from "./orderFormValues";
import type { RevisableOrder } from "./revisableOrder";
import { useCompareRevised } from "./useCompareRevised";
import { useOrderDraftOptions } from "./useOrderDraftOptions";
import { usePoRevision } from "./usePoRevision";
import { usePriceMask } from "./usePriceMask";

/** The bar draws nothing while the panel is open, so the view has one primary button. */
const NO_ACTIONS: readonly DocumentAction[] = [];

/**
 * The form of a revised PO: the order as it stands, for the person to type over
 * what the customer's new PO says differently. Its one button shows what would
 * change, and saves nothing; the panel under it confirms. The customer and the
 * PO number are the order's own, so they cannot be changed here.
 */
export function RevisedPoDocument({
  record,
  currentPoVersionNo,
}: {
  /** The order as it was when the form opened. */
  record: RevisableOrder;
  /** The PO version the order is at now, which may have moved on since. */
  currentPoVersionNo: number;
}) {
  const { t } = useTranslation("orders");
  const { orderNo, poVersionNo } = record;
  const priceMasked = record.amount.masked;
  const client = useQueryClient();
  const [opening] = useState(() =>
    withKnownFacts(
      client,
      // The edit token belongs to a draft's save; a PO version has its own number.
      { ...fromDetail(record), version: null },
      priceMasked,
    ),
  );
  const schema = useMemo(
    () => makeOrderFormSchema(t, priceMasked),
    [t, priceMasked],
  );
  const form = useZodForm<OrderFormInput, OrderFormOutput>({
    schema,
    defaultValues: opening,
    prepare: withoutBlankTail,
  });
  const { isDirty } = useFormState({ control: form.control });
  const compare = t("revise.compare");
  const { notice, onSave } = useCompareRevised({ form, record, priceMasked });
  const revision = usePoRevision({
    form,
    notice,
    asked: {
      revises: poVersionNo,
      returnFocusTo: () => buttonNamed(compare),
    },
  });
  const actions = useMemo<DocumentAction[]>(
    () => [
      {
        id: "compare",
        kind: "save",
        permission: "orders.edit",
        label: compare,
        icon: FileDiff,
      },
    ],
    [compare],
  );
  const draftOptions = useOrderDraftOptions(priceMasked, poVersionNo);
  return (
    <DocumentForm
      formId="revised-po-form"
      form={form}
      title={t("revise.title", { orderNo })}
      number={orderNo}
      description={t("revise.description")}
      demo="synthetic"
      back={{ to: orderHref(orderNo), label: orderNo }}
      sectionTitles={{
        header: t("form.sections.header"),
        lines: t("form.sections.lines"),
      }}
      formLabel={t("revise.formLabel")}
      status={{
        family: "draft",
        label: t("revise.status", { next: currentPoVersionNo + 1 }),
      }}
      notices={revision.node}
      header={
        <OrderHeaderFields form={form} readOnly={revision.open} fixed="order" />
      }
      lines={
        <OrderLines
          form={form}
          priceMask={usePriceMask(priceMasked)}
          locked={revision.open}
        />
      }
      actions={revision.open ? NO_ACTIONS : actions}
      draftKey={`order.${orderNo}.revised`}
      draftOptions={draftOptions}
      onSave={onSave}
      {...(isDirty
        ? {}
        : { saveBlocked: t("revise.nothingYet", { current: poVersionNo }) })}
    />
  );
}

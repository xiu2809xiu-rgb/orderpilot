import type { SalesOrderDetail } from "@orderpilot/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  DocumentForm,
  type DocumentAction,
  type DocumentRecordState,
} from "@/components/document-form";
import { useZodForm } from "@/components/form";
import {
  LinesFooter,
  LinesGrid,
  type LineTotals,
} from "@/components/lines-grid";
import { todayInSingapore } from "@/lib/format";
import { OrderFormNotices } from "./OrderFormNotices";
import { LineContext } from "./LineContext";
import { withKnownFacts } from "./lineFacts";
import { OrderHeaderFields } from "./OrderHeaderFields";
import type { ReadOnlyReason } from "./OrderNotices";
import { statusOf } from "./orderDocumentParts";
import {
  makeOrderFormSchema,
  type OrderFormInput,
  type OrderFormOutput,
} from "./orderFormSchema";
import { blankOrder, fromDetail, withoutBlankTail } from "./orderFormValues";
import { searchItems } from "./orderSearches";
import { useLineColumns } from "./useLineColumns";
import { useOrderActions } from "./useOrderActions";
import { useOrderParts } from "./useOrderParts";
import { useOrderSave } from "./useOrderSave";
import { usePoRevision } from "./usePoRevision";
import { useSubmitOrder } from "./useSubmitOrder";
import type { SeededOrder } from "./useSeededOrder";

/** The bar draws nothing while the revision panel is open, so the view has one primary button. */
const NO_ACTIONS: readonly DocumentAction[] = [];

interface OrderDocumentProps {
  /** Null while the order is new. */
  record: SalesOrderDetail | null;
  /** While the record is not in hand: the template draws it instead of the form. */
  state?: DocumentRecordState;
  /** Read from the server's own masking, so the web copies no rule of it. */
  priceMasked: boolean;
  /** Why this page cannot be edited, or null when it can. */
  readOnly: ReadOnlyReason | null;
  onReload: () => void;
  /** Set for a new order started from a confirmed PO. */
  seeded?: SeededOrder | null;
  /** The customer a new order starts with. Read once, when the form opens. */
  customer?: OrderFormInput["customer"];
}

/**
 * The sales order as a document: header, lines, footer and tabs, for a new
 * order and for a saved one. The form starts from the record and never
 * from a later one: the page gives this component a new key when the record
 * moves on, so typing and focus survive the form's own saves.
 */
export function OrderDocument({
  record,
  state,
  priceMasked,
  readOnly,
  onReload,
  seeded = null,
  customer = null,
}: OrderDocumentProps) {
  // The second namespace is the panel's: its words load with the page, because
  // a namespace that loads when the panel opens suspends the whole page behind
  // its skeleton, and the form's draft is read again when the page comes back.
  const { t } = useTranslation(["orders", "directions-orders"]);
  const orderNo = record?.orderNo ?? null;
  // Kept from the first moment: the draft's key names it, and a key that
  // changed under the form would put it back to its first values.
  const [forCustomer] = useState(customer);
  const blank = () => blankOrder(todayInSingapore(), forCustomer);
  const client = useQueryClient();
  const [opening] = useState(() =>
    withKnownFacts(
      client,
      seeded?.defaults ?? (record ? fromDetail(record) : blank()),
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
  const save = useOrderSave({ form, orderNo, priceMasked, seeded });
  const revision = usePoRevision({ form, notice: save.notice });
  // While the panel is open the form shows what a confirmation would send, so
  // nothing in it can be changed.
  const locked = readOnly !== null || revision.open;
  const submit = useSubmitOrder({
    form,
    record,
    serverPaths: save.serverPaths,
    onReload,
    canReopen: state === undefined,
  });
  const actions = useOrderActions({
    form,
    orderNo,
    editable: readOnly === null,
    submit: submit.action,
    saveAndNew: seeded === null,
  });
  const columns = useLineColumns();
  const parts = useOrderParts({
    orderNo,
    readOnly,
    priceMasked,
    seeded,
    customerNo: forCustomer?.number ?? null,
  });
  const captureState = record?.captureState ?? null;
  // A refused role is not starting an order, so the page does not say so.
  const pageTitle = orderNo
    ? t("form.title", { number: orderNo })
    : t(state?.kind === "denied" ? "title" : "form.newTitle");

  return (
    <>
      <DocumentForm
        formId="order-form"
        form={form}
        title={pageTitle}
        number={orderNo ?? ""}
        demo="synthetic"
        back={{ to: "/orders", label: t("form.back") }}
        sectionTitles={{
          header: t("form.sections.header"),
          lines: t("form.sections.lines"),
        }}
        formLabel={t("form.formLabel")}
        {...(readOnly === null
          ? {
              description: t(
                orderNo ? "form.draftDescription" : "form.newDescription",
              ),
            }
          : {})}
        notices={
          <OrderFormNotices
            form={form}
            seeded={seeded}
            locked={locked}
            notice={save.notice}
            readOnly={readOnly}
            revision={revision}
            onReload={onReload}
          />
        }
        header={
          <OrderHeaderFields
            form={form}
            readOnly={locked}
            poLocked={seeded !== null}
          />
        }
        lines={
          <>
            <LinesGrid
              label={t("form.lines.tableLabel")}
              columns={columns}
              searchItems={searchItems}
              readOnly={locked}
              priceMask={parts.priceMask}
              itemPrice="reference"
              itemDescription="own"
              footer={(totals: LineTotals) => (
                <div className="space-y-s1">
                  <LinesFooter totals={totals} />
                  <p className="measure text-xs text-muted-foreground">
                    {t("form.lines.hint")}
                    {readOnly === null && !priceMasked ? (
                      <> {t("form.lines.priceHint")}</>
                    ) : null}
                  </p>
                </div>
              )}
            />
            <LineContext
              form={form}
              priceMasked={priceMasked}
              paused={captureState === "void"}
              editable={!locked}
            />
          </>
        }
        status={statusOf(t, record, captureState)}
        actions={revision.open ? NO_ACTIONS : actions}
        draftKey={parts.draftKey}
        draftOptions={parts.draftOptions}
        attachments={parts.attachments}
        attach={parts.attach}
        allowClean={seeded !== null}
        onSave={save.onSave}
        onSaved={save.onSaved}
        serverPaths={save.serverPaths}
        nextValues={blank}
        {...(readOnly
          ? { saveBlocked: t(`form.notices.readOnly.${readOnly}`) }
          : {})}
        {...(state ? { state } : {})}
        tabs={parts.tabs}
      />
      {submit.dialog}
    </>
  );
}

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useLocation, useParams } from "react-router";
import {
  DocumentStatePage,
  type DocumentRecordState,
} from "@/components/document-form";
import {
  orderHref,
  revisedPoHref,
} from "@/features/directions/screens/home/homeLinks";
import { OrderNotFound } from "@/features/directions/screens/order/OrderNotFound";
import {
  canonicalOrderNo,
  isOrderNo,
} from "@/features/directions/screens/order/orderNumber";
import { ApiError } from "@/lib/api/errors";
import { useOrdersOne } from "@/lib/api/generated/endpoints/orders/orders";
import { hasPermission, useSessionStore } from "@/stores/session";
import { askedItems, useLineFactsComing } from "./lineFacts";
import { ORDER_FORM_WORDS } from "./orderFormWords";
import { isRevisable, type RevisableOrder } from "./revisableOrder";
import { RevisedPoDocument } from "./RevisedPoDocument";

/**
 * Entering the revised PO of an order, at /orders/:orderNo/revised-po. The form
 * opens with the order's own values, so that a person types only what the new
 * PO says differently. An order that takes no revised PO (a draft or a void
 * order, a sample, one whose PI has gone out) leads to its own page, and a role
 * that may not change an order reads that and asks the server nothing.
 */
export default function RevisedPoPage() {
  // Every word file of the form, asked for at the start (app/pageWords.test.ts).
  const { t } = useTranslation(ORDER_FORM_WORDS);
  const { orderNo: typed = "" } = useParams();
  const { search, hash } = useLocation();
  const orderNo = canonicalOrderNo(typed);
  const valid = isOrderNo(orderNo);
  const mayEdit = hasPermission(
    useSessionStore((state) => state.session),
    "orders.edit",
  );
  // Asked for anew each time the page opens, and the form waits for that answer:
  // what another page kept can be the order before somebody else changed it, and
  // the form stays on what it opens with.
  const order = useOrdersOne(orderNo, {
    query: { enabled: valid && mayEdit, staleTime: 0 },
  });
  const record =
    order.isFetchedAfterMount && order.isSuccess ? order.data.data : null;
  const revisable = record && isRevisable(record) ? record : null;
  const coming = useLineFactsComing({
    itemNos: askedItems(revisable?.lines.map((line) => line.itemNo) ?? []),
    customerNo: revisable?.customerNo ?? "",
    priceMasked: revisable?.amount.masked ?? true,
  });
  // The order as the form opened with it. It stays, whatever a later answer
  // says, because somebody has typed over it.
  const [opened, setOpened] = useState<RevisableOrder | null>(null);
  const open = opened?.orderNo === orderNo ? opened : null;
  if (!open && revisable && !coming) setOpened(revisable);

  // The router redirects before this renders; this covers a page rendered without it.
  if (valid && orderNo !== typed) {
    return (
      <Navigate replace to={`${revisedPoHref(orderNo)}${search}${hash}`} />
    );
  }
  if (!valid) return <OrderNotFound orderNo={typed} />;
  if (open) return <RevisedPoDocument key={orderNo} record={open} />;
  if (record && !revisable) return <Navigate replace to={orderHref(orderNo)} />;
  if (order.error instanceof ApiError && order.error.status === 404) {
    return <OrderNotFound orderNo={orderNo} />;
  }
  let state: DocumentRecordState = {
    kind: "loading",
    fresh: true,
    firstIsFixed: true,
  };
  if (!mayEdit) state = { kind: "denied", description: t("revise.denied") };
  else if (order.isError && !record) {
    state = {
      kind: "error",
      error: order.error,
      onRetry: () => void order.refetch(),
    };
  }
  return (
    <DocumentStatePage
      state={state}
      title={t("revise.title", { orderNo })}
      description={t("revise.description")}
      demo="synthetic"
      status={{ family: "draft", label: t("form.statusNew") }}
      back={{ to: orderHref(orderNo), label: orderNo }}
      sectionTitles={{
        header: t("form.sections.header"),
        lines: t("form.sections.lines"),
      }}
    />
  );
}

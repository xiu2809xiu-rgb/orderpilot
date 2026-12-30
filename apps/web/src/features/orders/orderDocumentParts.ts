import type { OrderCaptureState, SalesOrderDetail } from "@orderpilot/shared";
import type { TFunction } from "i18next";
import type { ReactNode } from "react";
import type {
  DocumentStatus,
  DocumentTabsSpec,
} from "@/components/document-form";
import { CAPTURE_FAMILY } from "./captureFamily";
import type { ReadOnlyReason } from "./OrderNotices";

/**
 * The key a typed draft is stored under. A read-only page has a key of its own,
 * or a draft typed against the editable page would come back over a void order.
 * So has a new order that starts with a customer, or an order typed for someone
 * else would come back in place of the customer the person just chose.
 */
export function draftKeyOf(
  orderNo: string | null,
  readOnly: ReadOnlyReason | null,
  customerNo: string | null = null,
): string {
  if (orderNo === null) {
    return customerNo === null ? "order.new" : `order.new.${customerNo}`;
  }
  return readOnly === null ? `order.${orderNo}` : `order.${orderNo}.read`;
}

/** The badge by the title: the entry state, a sample, or a form not saved yet. */
export function statusOf(
  t: TFunction,
  record: SalesOrderDetail | null,
  captureState: OrderCaptureState | null,
): DocumentStatus {
  return {
    family: captureState ? CAPTURE_FAMILY[captureState] : "draft",
    label: captureState
      ? t(`captureStates.${captureState}`)
      : t(record ? "sampleTag" : "form.statusNew"),
  };
}

/**
 * The tabs under the form: empty ones say so, and a saved order has its log.
 * The Documents tab lists the PO the order was made from, when it was made from one.
 */
export function tabsOf(
  t: TFunction,
  orderNo: string | null,
  source: ReactNode = null,
): DocumentTabsSpec {
  const emptyText = t("form.tabsEmpty");
  return {
    timeline: { content: null, emptyText },
    checks: { content: null, emptyText },
    documents: { content: source, emptyText },
    ...(orderNo
      ? { log: { entityType: "Order" as const, entityId: orderNo } }
      : {}),
  };
}

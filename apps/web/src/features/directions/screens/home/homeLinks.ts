import { useMemo } from "react";
import { hasPermission, useSessionStore } from "@/stores/session";

/** An order's page, for a role that may read orders. */
export function orderHref(orderNo: string): string {
  return `/orders/${encodeURIComponent(orderNo)}`;
}

/**
 * An order's steps page: the page of the workflow area that has the payment
 * form, where the amount, the bank reference and the date are entered.
 */
export function stepsHref(orderNo: string): string {
  return `/workflows/orders/${encodeURIComponent(orderNo)}`;
}

/** The page that enters a revised PO of an order. */
export function revisedPoHref(orderNo: string): string {
  return `${orderHref(orderNo)}/revised-po`;
}

/** What `ask` says in the address of an order that asks for that message. */
export const REVISED_PO = "revised-po";

/** An SPR's own page, where it is read and decided. */
export function sprHref(recordNo: string): string {
  return `/workflows/sprs/${encodeURIComponent(recordNo)}`;
}

/**
 * Where an order and a step of the flow lead from the home page, for the
 * signed-in role. The Orders pages need `orders.read`; a role without it is
 * sent to the nearest page it may open, so no link on the home page lands on
 * a refusal.
 */
export function useOrderLinks() {
  const session = useSessionStore((state) => state.session);
  const orders = hasPermission(session, "orders.read");
  const edits = orders && hasPermission(session, "orders.edit");
  const writes =
    orders &&
    hasPermission(session, "drafts.read") &&
    hasPermission(session, "drafts.edit");
  return useMemo(
    () => ({
      order: (orderNo: string): string =>
        orders ? orderHref(orderNo) : stepsHref(orderNo),
      /** The orders at one step: `?step=` takes the tracker's step id. No link for a role that may not read Orders: there is nothing else to send it to. */
      step: (stepId: string): string | null =>
        orders ? `/orders?step=${stepId}` : null,
      /**
       * The request for a revised PO, among the order's messages. No link for a
       * role that may not write one. Following it stores nothing: the tab asks
       * who writes the first version.
       */
      revisedPo: (orderNo: string): string | null =>
        writes ? `${orderHref(orderNo)}?tab=messages&ask=${REVISED_PO}` : null,
      /** The page that enters the revised PO once it has come. No link for a role that may not change an order. */
      enterRevisedPo: (orderNo: string): string | null =>
        edits ? revisedPoHref(orderNo) : null,
    }),
    [orders, writes, edits],
  );
}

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
  return useMemo(
    () => ({
      order: (orderNo: string): string =>
        orders ? orderHref(orderNo) : stepsHref(orderNo),
      /** The orders at one step: `?step=` takes the tracker's step id. No link for a role that may not read Orders: there is nothing else to send it to. */
      step: (stepId: string): string | null =>
        orders ? `/orders?step=${stepId}` : null,
    }),
    [orders],
  );
}

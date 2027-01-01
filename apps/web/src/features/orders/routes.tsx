import { Suspense, lazy } from "react";
import type { ComponentType, LazyExoticComponent } from "react";
import type { LoaderFunctionArgs, RouteObject } from "react-router";
import { Splash } from "@/app/Splash";
import {
  canonicalOrderNo,
  isOrderNo,
} from "@/features/directions/screens/order/orderNumber";
import { leadOn } from "@/lib/leadOn";
import type { RecordHandle } from "@/lib/records";

const NewOrderPage = lazy(() => import("./NewOrderPage"));
const OrderRoute = lazy(() => import("./OrderRoute"));
const RevisedPoPage = lazy(() => import("./RevisedPoPage"));

function element(Page: LazyExoticComponent<ComponentType>) {
  return (
    <Suspense fallback={<Splash />}>
      <Page />
    </Suspense>
  );
}

/**
 * An order number typed in lower case is the same order. Redirecting before the
 * page renders keeps the strip of open records to one tab per order: a
 * lower-case address would otherwise become a tab of its own for a moment.
 * `below` is the page under the order's own that the address names.
 */
const inCapitals =
  (below = "") =>
  ({ params, request }: LoaderFunctionArgs) => {
    const typed = params.orderNo ?? "";
    const canonical = canonicalOrderNo(typed);
    if (canonical === typed || !isOrderNo(canonical)) return null;
    // The router hands a loader the address without its hash, so only the query is kept.
    const { search } = new URL(request.url);
    return leadOn(request, `/orders/${canonical}${below}${search}`);
  };

export const canonicalOrderAddress = inCapitals();

/**
 * The pages below /orders. An order's page carries the record handle that an
 * item's or a customer's page has, so it opens as a tab named by its number and
 * is one of the open records the shell reads (the strip, and whatever lists
 * them). The tab is the page's path, so one order is one tab, whatever the
 * query says. The form of its revised PO is no record: it has a name in the
 * trail, and no tab.
 */
export const orderRoutes: RouteObject[] = [
  {
    path: "new",
    handle: { crumb: "orders:newCrumb" },
    element: element(NewOrderPage),
  },
  {
    path: ":orderNo",
    loader: canonicalOrderAddress,
    handle: {
      record: { kind: "order", param: "orderNo" },
    } satisfies RecordHandle,
    element: element(OrderRoute),
  },
  {
    path: ":orderNo/revised-po",
    loader: inCapitals("/revised-po"),
    handle: { crumb: "orders:revise.crumb" },
    element: element(RevisedPoPage),
  },
];

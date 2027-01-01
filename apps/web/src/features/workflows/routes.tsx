import { Suspense, lazy } from "react";
import type { RouteObject } from "react-router";
import { Splash } from "@/app/Splash";
import { sprPath } from "@/features/sprs/addresses";
import { movedRoute } from "@/lib/movedRoute";
import type { RecordHandle } from "@/lib/records";

const RemindersPage = lazy(() => import("./RemindersPage"));
const OrderStepsPage = lazy(() => import("./OrderStepsPage"));

function page(
  path: string,
  Page: React.LazyExoticComponent<React.ComponentType>,
  crumb: string,
  record?: RecordHandle["record"],
): RouteObject {
  return {
    path,
    element: (
      <Suspense fallback={<Splash />}>
        <Page />
      </Suspense>
    ),
    handle: { crumb, record },
  };
}

/** The pages below /workflows. The inbox is the feature's own index page. */
export const workflowRoutes: RouteObject[] = [
  page("reminders", RemindersPage, "workflows:nav.reminders"),
  page("orders/:orderNo", OrderStepsPage, "workflows:order.crumb", {
    kind: "orderSteps",
    param: "orderNo",
  }),
  // The page of an SPR opens from the SPR list (features/sprs). Tasks, the home
  // page and whatever somebody saved still lead here.
  movedRoute("sprs/:recordNo", ({ recordNo = "" }) => sprPath(recordNo)),
];

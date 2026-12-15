import { Truck } from "lucide-react";
import { lazy, Suspense } from "react";
import { Splash } from "@/app/Splash";
import { registerAction } from "@/lib/actions";
import { defineFeature } from "../define";

registerAction({
  id: "tracker.open",
  label: "quickActions.tracker",
  icon: Truck,
  permission: "tracker.read",
  quick: true,
  keywords: ["orders", "status"],
  run: ({ navigate }) => {
    navigate("/order-tracker");
  },
});

const OrderDetailPage = lazy(() => import("./OrderDetailPage"));

export default defineFeature({
  id: "order-tracker",
  namespace: "order-tracker",
  path: "order-tracker",
  permission: "tracker.read",
  menu: [
    {
      id: "order-tracker.tracker",
      module: "reports",
      label: "order-tracker:menu.tracker",
      to: "/order-tracker",
      icon: Truck,
    },
  ],
  // The home tiles that used to list here moved to Orders (#269): Orders
  // opens the same lists, and a role that reaches them always holds
  // orders.read too.
  cues: [],
  Page: lazy(() => import("./OrderTrackerPage")),
  // The order's own page shares the feature's guard.
  children: [
    {
      path: ":orderNo",
      handle: { record: { kind: "order", param: "orderNo" } },
      element: (
        <Suspense fallback={<Splash />}>
          <OrderDetailPage />
        </Suspense>
      ),
    },
  ],
});

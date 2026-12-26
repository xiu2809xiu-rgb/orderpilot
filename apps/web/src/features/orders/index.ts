import { ClipboardList, FilePlus } from "lucide-react";
import { lazy } from "react";
import { registerAction } from "@/lib/actions";
import { defineFeature } from "../define";
import { orderRoutes } from "./routes";

// Ctrl+K and the home page offer it to the roles that may start an order.
registerAction({
  id: "orders.new",
  label: "quickActions.newOrder",
  icon: FilePlus,
  permission: "orders.create",
  quick: true,
  keywords: ["order", "po", "customer", "enter"],
  run: ({ navigate }) => {
    navigate("/orders/new");
  },
});

// The tracker's filters use the sample data's status codes, never area 2's
// state machine: area 2's API replaces them along with the mock reader.
const READY_TO_PICK = "sample-ready-to-pick";

export default defineFeature({
  id: "orders",
  namespace: "orders",
  path: "orders",
  permission: "orders.read",
  menu: [
    {
      id: "orders.orders",
      module: "sales",
      label: "orders:menu.orders",
      to: "/orders",
      icon: ClipboardList,
    },
  ],
  cues: [
    {
      id: "openOrders",
      roles: ["PRODUCT_MANAGER", "APPROVER", "SUPPORT", "MANAGEMENT"],
      to: "/orders?open=true",
      api: "/tracker/orders?open=true",
    },
    {
      id: "overdue",
      roles: ["MANAGEMENT"],
      to: "/orders?overdue=true",
      api: "/tracker/orders?overdue=true",
    },
    {
      id: "waitingForApproval",
      roles: ["PRODUCT_MANAGER"],
      to: "/orders?status=sample-pending-approval",
      api: "/tracker/orders?status=sample-pending-approval",
    },
    {
      id: "documentsToConfirm",
      roles: ["SUPPORT"],
      to: "/orders?documentToConfirm=true",
      api: "/tracker/orders?documentToConfirm=true",
    },
    {
      id: "readyToPick",
      roles: ["WAREHOUSE", "LOGISTICS", "MANAGEMENT"],
      to: `/orders?status=${READY_TO_PICK}`,
      api: `/tracker/orders?status=${READY_TO_PICK}`,
    },
  ],
  // One workspace for every order: the list, the stage of each and a side peek.
  Page: lazy(() => import("@/features/directions/screens/orders/OrdersScreen")),
  children: orderRoutes,
});

import { ShoppingCart } from "lucide-react";
import { lazy } from "react";
import { registerAction } from "@/lib/actions";
import { defineFeature } from "../define";
import { WAITING_SPRS, WAITING_SPRS_API } from "./addresses";
import { sprRoutes } from "./routes";

registerAction({
  id: "sprs.waiting",
  label: "actions.waiting",
  namespace: "sprs",
  icon: ShoppingCart,
  permission: "spr.read",
  keywords: ["requisition", "purchase", "approve"],
  run: ({ navigate }) => {
    navigate(WAITING_SPRS);
  },
});

export default defineFeature({
  id: "sprs",
  namespace: "sprs",
  path: "sprs",
  permission: "spr.read",
  menu: [
    {
      id: "sprs.sprs",
      module: "purchasing",
      label: "sprs:menu.sprs",
      to: "/sprs",
      icon: ShoppingCart,
      count: {
        api: WAITING_SPRS_API,
        // Management holds the permission too, but has no inbox: nothing waits for it here.
        permissions: ["approvals.decide", "tasks.complete"],
        to: WAITING_SPRS,
      },
    },
  ],
  Page: lazy(() => import("./SprsPage")),
  children: sprRoutes,
});

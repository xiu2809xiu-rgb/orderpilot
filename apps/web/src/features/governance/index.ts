import { ShieldCheck, Users } from "lucide-react";
import { lazy } from "react";
import { registerAction } from "@/lib/actions";
import { defineFeature } from "../define";

registerAction({
  id: "governance.users",
  label: "quickActions.users",
  icon: Users,
  permission: "users.read",
  keywords: ["people", "accounts"],
  run: ({ navigate }) => {
    navigate("/governance?tab=users");
  },
});
registerAction({
  id: "governance.matrix",
  label: "quickActions.matrix",
  icon: ShieldCheck,
  permission: "roles.read",
  keywords: ["roles", "access"],
  run: ({ navigate }) => {
    navigate("/governance?tab=matrix");
  },
});

export default defineFeature({
  id: "governance",
  namespace: "governance",
  path: "governance",
  permission: "roles.read",
  menu: [
    {
      id: "governance.users",
      module: "system",
      label: "governance:menu.users",
      to: "/governance?tab=users",
      icon: Users,
      permission: "users.read",
    },
    {
      id: "governance.roles",
      module: "system",
      label: "governance:menu.roles",
      to: "/governance?tab=matrix",
      icon: ShieldCheck,
      isDefaultTab: true,
    },
  ],
  Page: lazy(() => import("./GovernancePage")),
});

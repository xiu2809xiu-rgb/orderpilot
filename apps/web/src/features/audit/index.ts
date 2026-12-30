import { ScrollText } from "lucide-react";
import { lazy } from "react";
import { registerAction } from "@/lib/actions";
import { defineFeature } from "../define";

registerAction({
  id: "audit.trail",
  label: "quickActions.audit",
  icon: ScrollText,
  permission: "audit.read",
  keywords: ["log", "history"],
  run: ({ navigate }) => {
    navigate("/audit");
  },
});

export default defineFeature({
  id: "audit",
  namespace: "audit",
  path: "audit",
  permission: "audit.read",
  menu: [
    {
      id: "audit.log",
      module: "system",
      label: "audit:menu.log",
      to: "/audit",
      icon: ScrollText,
    },
  ],
  Page: lazy(() => import("./AuditPage")),
});

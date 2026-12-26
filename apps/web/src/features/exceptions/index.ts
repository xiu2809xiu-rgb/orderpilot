import { TriangleAlert } from "lucide-react";
import { lazy } from "react";
import { registerAction } from "@/lib/actions";
import { defineFeature } from "../define";
import { OPEN_EXCEPTIONS_API } from "./openExceptions";

registerAction({
  id: "exceptions.open",
  label: "quickActions.exceptions",
  icon: TriangleAlert,
  permission: "exceptions.read",
  quick: true,
  keywords: ["mismatch", "problems"],
  run: ({ navigate }) => {
    navigate("/exceptions?state=OPEN");
  },
});

export default defineFeature({
  id: "exceptions",
  namespace: "exceptions",
  path: "exceptions",
  permission: "exceptions.read",
  menu: [
    {
      id: "exceptions.exceptions",
      module: "reports",
      label: "exceptions:menu.exceptions",
      to: "/exceptions?state=OPEN",
      icon: TriangleAlert,
      count: { api: OPEN_EXCEPTIONS_API },
    },
  ],
  cues: [
    {
      id: "openExceptions",
      roles: [
        "APPROVER",
        "SUPPORT",
        "WAREHOUSE",
        "FINANCE",
        "LOGISTICS",
        "MANAGEMENT",
        "AUDITOR",
      ],
      to: "/exceptions?state=OPEN",
      api: OPEN_EXCEPTIONS_API,
    },
  ],
  Page: lazy(() => import("./ExceptionsPage")),
});

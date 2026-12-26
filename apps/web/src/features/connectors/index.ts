import { Plug } from "lucide-react";
import { lazy } from "react";
import { defineFeature } from "../define";

export default defineFeature({
  id: "connectors",
  namespace: "connectors",
  path: "connectors",
  permission: "settings.manage",
  menu: [
    {
      id: "connectors.connectors",
      module: "system",
      label: "connectors:menu.connectors",
      to: "/connectors",
      icon: Plug,
    },
  ],
  cues: [],
  Page: lazy(() => import("./ConnectorsPage")),
});

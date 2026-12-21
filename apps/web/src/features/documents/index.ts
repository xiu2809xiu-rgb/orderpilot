import { FileText } from "lucide-react";
import { lazy } from "react";
import { defineFeature } from "../define";

export default defineFeature({
  id: "documents",
  namespace: "documents",
  path: "documents",
  permission: "documents.read",
  menu: [
    {
      id: "documents.documents",
      module: "documents",
      label: "documents:menu.documents",
      to: "/documents",
      icon: FileText,
      // Only a role that uploads can have documents of its own (ADR 0094).
      permission: "documents.upload",
    },
  ],
  cues: [],
  Page: lazy(() => import("./DocumentsPage")),
});

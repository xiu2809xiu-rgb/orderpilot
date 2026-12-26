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
      // Only a role that uploads can have documents of its own (ADR 0094). A role
      // that may read but not upload can still open the address, by design: it sees
      // the empty list, which DocumentsPage.test.tsx covers.
      permission: "documents.upload",
    },
  ],
  cues: [],
  Page: lazy(() => import("./DocumentsPage")),
});

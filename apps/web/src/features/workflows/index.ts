import { BellRing, Clock, Inbox } from "lucide-react";
import { lazy } from "react";
import { registerAction } from "@/lib/actions";
import { defineFeature } from "../define";
import { workflowRoutes } from "./routes";
import { storedTasksApi } from "./storedTasks";

registerAction({
  id: "workflows.inbox",
  label: "quickActions.inbox",
  icon: Inbox,
  permission: "tasks.complete",
  keywords: ["tasks", "my work"],
  run: ({ navigate }) => {
    navigate("/workflows");
  },
});
registerAction({
  id: "workflows.overdue",
  label: "quickActions.overdue",
  icon: Clock,
  permission: "tasks.complete",
  keywords: ["late", "tasks"],
  run: ({ navigate }) => {
    navigate("/workflows?overdue=true");
  },
});
registerAction({
  id: "workflows.reminders",
  label: "quickActions.reminders",
  icon: BellRing,
  permission: "tasks.complete",
  run: ({ navigate }) => {
    navigate("/workflows/reminders");
  },
});

export default defineFeature({
  id: "workflows",
  namespace: "workflows",
  path: "workflows",
  permission: "workflows.read",
  menu: [
    {
      id: "workflows.myTasks",
      module: "home",
      label: "workflows:menu.myTasks",
      to: "/workflows",
      icon: Inbox,
      permission: "tasks.complete",
      count: { api: storedTasksApi() },
    },
  ],
  Page: lazy(() => import("./WorkflowsPage")),
  children: workflowRoutes,
});

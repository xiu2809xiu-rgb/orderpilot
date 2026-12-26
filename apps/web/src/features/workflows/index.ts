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
  quick: true,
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
  quick: true,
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
  quick: true,
  run: ({ navigate }) => {
    navigate("/workflows/reminders");
  },
});

const INBOX_TILE_ROLES = [
  "PRODUCT_MANAGER",
  "SUPPORT",
  "WAREHOUSE",
  "FINANCE",
  "LOGISTICS",
] as const;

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
  cues: [
    {
      id: "myTasks",
      roles: INBOX_TILE_ROLES,
      to: "/workflows",
      api: storedTasksApi(),
    },
    {
      id: "overdue",
      roles: [...INBOX_TILE_ROLES, "APPROVER"],
      to: "/workflows?overdue=true",
      api: storedTasksApi({ overdue: true }),
    },
    {
      id: "awaitingApproval",
      roles: ["APPROVER"],
      to: "/workflows?kind=APPROVE_SPR",
      api: storedTasksApi({ kind: "APPROVE_SPR" }),
    },
    {
      id: "awaitingApproval",
      roles: ["MANAGEMENT"],
      to: "/workflows?role=APPROVER&kind=APPROVE_SPR",
      api: storedTasksApi({ role: "APPROVER", kind: "APPROVE_SPR" }),
      permission: "workflows.inboxes.any",
    },
    {
      id: "awaitingPayment",
      roles: ["FINANCE"],
      to: "/workflows?kind=CONFIRM_PAYMENT",
      api: storedTasksApi({ kind: "CONFIRM_PAYMENT" }),
    },
    {
      id: "awaitingPayment",
      roles: ["MANAGEMENT"],
      to: "/workflows?role=FINANCE&kind=CONFIRM_PAYMENT",
      api: storedTasksApi({ role: "FINANCE", kind: "CONFIRM_PAYMENT" }),
      permission: "workflows.inboxes.any",
    },
  ],
  Page: lazy(() => import("./WorkflowsPage")),
  children: workflowRoutes,
});

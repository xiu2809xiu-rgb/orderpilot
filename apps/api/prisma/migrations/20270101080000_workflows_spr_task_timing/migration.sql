-- When the coordinator's two SPR tasks are due, and when they remind and escalate (#251, point 1).
-- Data only: two rows, and no table, column or enum changes.
--
-- A release runs the migrations and not the seed (ADR 0086, decision 7). The sweep sends nothing
-- for a kind of task with no row here, so without these the coordinator would never be reminded
-- on a server that is not seeded. The values are our drafts (A-37), the ones DEFAULT_TASK_SLAS has
-- in packages/shared/src/workflows/task-sla.ts, and a test holds the two together. A row that is
-- already there stays as it is, because an administrator may have changed it.
INSERT INTO "WorkflowTaskSla" ("taskKind", "dueAfterMinutes", "remindBeforeMinutes", "escalateAfterMinutes", "escalateToRole", "updatedAt")
VALUES
  ('ROUTE_SPR', 480, 120, 480, 'APPROVER', CURRENT_TIMESTAMP),
  ('HAND_BACK_SPR', 480, 120, 480, 'APPROVER', CURRENT_TIMESTAMP)
ON CONFLICT DO NOTHING;

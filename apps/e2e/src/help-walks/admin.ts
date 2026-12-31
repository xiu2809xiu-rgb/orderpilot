import { expect } from "../fixtures.js";
import type { HelpWalk } from "../help-walker.js";
import { ask } from "./lookup.js";

const ROLES = "apps/web/src/features/governance";
const PICTURES = "apps/web/src/app/pages/settings/PictureReviewPanel.test.tsx";

export const ADMIN_WALKS = {
  "change-permissions": {
    as: "SYSTEM_ADMIN",
    async go(w) {
      await w.menu("Roles");
      await w.see("Copy a role");
    },
  },
  "disable-user": {
    as: "SYSTEM_ADMIN",
    async go(w) {
      await w.menu("Users");
      await w.see("Disable");
    },
    elsewhere: { [`${ROLES}/UsersTab.test.tsx`]: ["Enable"] },
  },
  "add-user": { as: "SYSTEM_ADMIN" },
  "reset-two-step": {
    as: "SYSTEM_ADMIN",
    go: (w) => w.menu("Users"),
    elsewhere: {
      [`${ROLES}/UsersTab.twoStepReset.test.tsx`]: ["Reset two-step"],
      "apps/e2e/tests/governance.spec.ts": ["Hold to reset two-step"],
    },
  },
  "review-pictures": {
    as: "SYSTEM_ADMIN",
    go: (w) => w.settings("Profile pictures"),
    elsewhere: {
      [PICTURES]: [
        "Approve",
        "Reject",
        "Reason",
        "Reject picture",
        "Approved",
        "Take down",
      ],
    },
  },
  "audit-log": {
    as: "SYSTEM_ADMIN",
    async go(w) {
      await w.menu("Audit log");
      await w.see("Search");
      await w.press("More filters");
      await w.see("Person", "Action");
      await w.press("More filters");
      await w.press("Details");
    },
  },
  refusals: {
    as: "SYSTEM_ADMIN",
    async go(w) {
      await w.menu("Audit log");
      await w.press("Refusals only");
      await w.press("Details");
    },
  },
  "audit-chain": {
    as: "SYSTEM_ADMIN",
    async go(w) {
      await w.menu("Audit log");
      await w.press("Check the chain");
    },
  },
  "ai-cost": {
    as: "APPROVER",
    async go(w) {
      // The tab is empty until somebody has used the AI.
      await ask(w, "Where is order SO-0006?");
      await expect(w.named("Mock AI")).toBeVisible();
      await w.page.goto("/");
      await w.menu("Monitoring");
      await w.press("AI usage and cost");
      await w.see("Cost per feature", "Latest calls");
    },
  },
  "ai-limit": {
    as: "SYSTEM_ADMIN",
    async go(w) {
      await w.settings("AI assistant");
      await w.see("Today's use");
    },
  },
  "ai-data": {
    as: "SYSTEM_ADMIN",
    async go(w) {
      await w.menu("Roles");
      await w.press("Data sent to AI");
      await w.menu("Monitoring");
      await w.see("AI usage and cost");
    },
  },
  connections: {
    as: "SYSTEM_ADMIN",
    async go(w) {
      await w.menu("Connectors");
      await w.press("Check connections");
      await w.see("Up");
    },
    elsewhere: {
      "apps/web/src/features/connectors/ConnectorsPage.test.tsx": [
        "Degraded",
        "Down",
      ],
    },
  },
  "test-ai": {
    as: "SYSTEM_ADMIN",
    async go(w) {
      await w.settings("AI assistant");
      await w.press("Send a test request");
    },
  },
  "system-health": {
    as: "SYSTEM_ADMIN",
    async go(w) {
      await w.settings("System health");
      await w.press("Check again");
    },
  },
} satisfies Partial<Record<string, HelpWalk>>;

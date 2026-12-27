import { ROLES, type Role } from "@orderpilot/shared";
import { screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { useSessionStore } from "@/stores/session";
import {
  OVERDUE_ORDER,
  REFUSED_EVENT,
  RULES,
  loadHomeNamespaces,
  makeTask,
  renderHome,
  serveHome,
} from "./homeTestKit";

/**
 * Which parts Home has for each of the nine roles, in the order it draws them,
 * and what stands large at the top. A part that is not for the role is not
 * drawn, and what it reads is not asked for.
 */
interface Expected {
  /** The names of the parts, top to bottom. */
  parts: string[];
  /** The one large sentence. */
  lead: string;
  /** What the page asks the server for. */
  asks: string[];
}

const TASKS = "GET /api/v1/workflows/tasks";
const FLOW = "GET /api/v1/tracker/flow";
const LATE = "GET /api/v1/tracker/orders?overdue=true&pageSize=5";
const REFUSED = "GET /api/v1/audit/events?refusalsOnly=true&pageSize=5";
const PACK = "Pack the order for Synthetic Harbour Traders";

const TEAM: Expected = {
  parts: ["My timeline", "Orders in each step"],
  lead: PACK,
  asks: [TASKS, FLOW],
};

const BY_ROLE: Record<Role, Expected> = {
  SYSTEM_ADMIN: {
    parts: ["System health", "Business rules", "Refused actions"],
    lead: "Every service is up",
    asks: [
      "GET /api/v1/system/checks/status",
      "GET /api/v1/workflows/open-rules",
      REFUSED,
    ],
  },
  PRODUCT_MANAGER: TEAM,
  APPROVER: {
    parts: ["My timeline", "Overdue orders", "Orders in each step"],
    lead: PACK,
    asks: [TASKS, FLOW, LATE],
  },
  SUPPORT: TEAM,
  WAREHOUSE: TEAM,
  FINANCE: TEAM,
  LOGISTICS: TEAM,
  MANAGEMENT: {
    parts: ["Overdue orders", "Orders in each step"],
    lead: "SO-0045 is 3 days late",
    asks: [LATE, FLOW],
  },
  AUDITOR: {
    parts: ["Refused actions", "Orders in each step"],
    lead: "Hafiz Rahman was refused viewing the audit trail",
    asks: [REFUSED, FLOW],
  },
};

beforeAll(async () => {
  await loadHomeNamespaces();
});

beforeEach(() => {
  useSessionStore.setState({ status: "anonymous", session: null });
});

describe("the home page of each role", () => {
  it("is tested for every role there is", () => {
    expect(Object.keys(BY_ROLE).sort()).toEqual([...ROLES].sort());
  });

  it.each(ROLES)(
    "has the parts that are its own as %s, and asks for no others",
    async (role) => {
      const want = BY_ROLE[role];
      const served = serveHome({
        tasks: [makeTask({ assigneeRole: role })],
        overdue: [OVERDUE_ORDER],
        refused: [REFUSED_EVENT],
        rules: RULES,
      });
      renderHome(role);
      expect(
        await screen.findByText(want.lead, { selector: ".home-lead" }),
      ).toBeVisible();
      expect(document.querySelectorAll(".home-lead")).toHaveLength(1);
      expect(
        screen
          .getAllByRole("heading", { level: 2 })
          .map((heading) => heading.textContent),
      ).toEqual(want.parts);
      await waitFor(() => {
        expect([...new Set(served.calls)].sort()).toEqual(
          [...want.asks].sort(),
        );
      });
    },
  );
});

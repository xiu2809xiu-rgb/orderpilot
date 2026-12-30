import { INBOX_ROLES, type Role } from "@orderpilot/shared";
import { screen, within } from "@testing-library/react";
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
 * The order of Home: one large thing first, and each part after it quieter.
 * Nothing on the page says the same thing twice.
 */
beforeAll(async () => {
  await loadHomeNamespaces();
});

beforeEach(() => {
  useSessionStore.setState({ status: "anonymous", session: null });
});

async function open(role: Role) {
  serveHome({
    tasks: [makeTask({ assigneeRole: role })],
    overdue: [OVERDUE_ORDER],
    refused: [REFUSED_EVENT],
    rules: RULES,
  });
  renderHome(role);
  await screen.findByRole("heading", { level: 1 });
  const steps = await screen.findByRole("region", {
    name: "Orders in each step",
  });
  await within(steps).findByRole("list");
}

const after = (first: Element, second: Element) =>
  Boolean(
    first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING,
  );

describe("the order of Home for a team with tasks", () => {
  it.each(INBOX_ROLES)(
    "has the timeline first and the orders in each step last (%s)",
    async (role) => {
      await open(role);
      expect(
        screen
          .getAllByRole("heading", { level: 2 })
          .map((heading) => heading.textContent),
      ).toEqual([
        "My timeline",
        ...(role === "APPROVER" ? ["Overdue orders"] : []),
        "Orders in each step",
      ]);
      const timeline = screen.getByRole("region", { name: "My timeline" });
      expect(
        within(timeline)
          .getAllByRole("heading", { level: 3 })
          .map((heading) => heading.textContent),
      ).toEqual(["Now", "Done today"]);
    },
  );

  it("has the buttons that start an order after the timeline and before the steps", async () => {
    await open("SUPPORT");
    const upload = screen.getByRole("link", { name: "Upload a PO" });
    expect(
      after(screen.getByRole("region", { name: "My timeline" }), upload),
    ).toBe(true);
    expect(
      after(
        upload,
        screen.getByRole("region", { name: "Orders in each step" }),
      ),
    ).toBe(true);
  });

  it("has one large sentence, no card, and none of the parts it used to repeat", async () => {
    await open("SUPPORT");
    await screen.findByText("Pack the order for Synthetic Harbour Traders");
    expect(document.querySelectorAll(".home-lead")).toHaveLength(1);
    expect(
      document.querySelectorAll('.dx-card, [data-slot="card"]'),
    ).toHaveLength(0);
    for (const gone of ["Needs you", "Your numbers", "Shortcuts"]) {
      expect(screen.queryByText(gone)).toBeNull();
    }
    // The customer of the task in hand is named once on the page.
    expect(screen.getAllByText(/Synthetic Harbour Traders/)).toHaveLength(1);
  });
});

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { useSessionStore } from "@/stores/session";
import { axeViolations } from "@/test/axe";
import {
  HOLDING,
  OVERDUE_ORDER,
  REFUSED_EVENT,
  RULES,
  loadHomeNamespaces,
  makeTask,
  renderHome,
  serveHome,
  type Served,
} from "./homeTestKit";

/**
 * The part a role gets besides its main one, chosen by permission: the overdue
 * orders under the timeline for a role with an inbox that may decide approvals
 * and read the tracker, and the refused actions under the rules for a role that
 * manages settings and reads the audit trail. Both are short lines, because the
 * large thing of the page stands above them. Each asks for its list only where
 * it is drawn.
 */
beforeAll(async () => {
  await loadHomeNamespaces();
});

beforeEach(() => {
  useSessionStore.setState({ status: "anonymous", session: null });
});

const OVERDUE = "Overdue orders";
const REFUSED = "Refused actions";
const REFUSAL = "Hafiz Rahman was refused viewing the audit trail";

const askedForOverdue = (served: Served) =>
  served.calls.some((call) => call.includes("overdue=true"));
const askedForRefused = (served: Served) =>
  served.calls.some((call) => call.includes("refusalsOnly=true"));

function serve() {
  return serveHome({
    tasks: [makeTask({ assigneeRole: "APPROVER" })],
    overdue: [OVERDUE_ORDER],
    overdueTotal: 21,
    refused: [REFUSED_EVENT],
    rules: RULES,
  });
}

describe("a role with an inbox that may decide approvals and read the tracker", () => {
  it("has the overdue orders as short lines under its timeline, with the way to all of them", async () => {
    serve();
    renderHome("APPROVER", { permissions: HOLDING.approvals });
    const section = await screen.findByRole("region", { name: OVERDUE });
    expect(
      await within(section).findByRole("link", {
        name: "Kandaleya Electronics (Pvt) Ltd",
      }),
    ).toHaveAttribute("href", "/orders/SO-0045");
    expect(section.querySelector(".home-lead")).toBeNull();
    expect(
      within(section).getByRole("link", { name: "View all 21 samples" }),
    ).toHaveAttribute("href", "/orders?overdue=true");
  });

  it("asks the server for the overdue orders, and not for the refused actions", async () => {
    const served = serve();
    renderHome("APPROVER", { permissions: HOLDING.approvals });
    await screen.findByText("Kandaleya Electronics (Pvt) Ltd");
    expect(askedForOverdue(served)).toBe(true);
    expect(askedForRefused(served)).toBe(false);
  });

  it("says in one line that no order is overdue", async () => {
    serveHome({ tasks: [makeTask({ assigneeRole: "APPROVER" })], overdue: [] });
    renderHome("APPROVER", { permissions: HOLDING.approvals });
    const section = await screen.findByRole("region", { name: OVERDUE });
    const empty = await within(section).findByText("No order is overdue");
    expect(empty).not.toHaveClass("home-lead");
  });

  it("shows the error with its trace id and a retry inside the part when the orders cannot load", async () => {
    const served = serveHome({
      tasks: [makeTask({ assigneeRole: "APPROVER" })],
      blockStatus: 500,
    });
    renderHome("APPROVER", { permissions: HOLDING.approvals });
    const section = await screen.findByRole("region", { name: OVERDUE });
    const alert = await within(section).findByRole("alert");
    expect(alert).toHaveTextContent("trace-home-1");
    const before = served.calls.length;
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() => {
      expect(served.calls.length).toBeGreaterThan(before);
    });
  });

  it("says the role may not read the orders, inside the part, when the server refuses", async () => {
    serveHome({
      tasks: [makeTask({ assigneeRole: "APPROVER" })],
      blockStatus: 403,
    });
    renderHome("APPROVER", { permissions: HOLDING.approvals });
    const section = await screen.findByRole("region", { name: OVERDUE });
    expect(
      await within(section).findByRole("heading", {
        name: "You do not have access to this",
      }),
    ).toBeVisible();
  });

  it("has no accessibility violation", async () => {
    serve();
    const { container } = renderHome("APPROVER", {
      permissions: HOLDING.approvals,
    });
    await screen.findByText("Kandaleya Electronics (Pvt) Ltd");
    await screen.findByText("106 sample orders");
    expect(await axeViolations(container)).toEqual([]);
  }, 60_000);

  it.each([
    ["decide approvals", ["tracker.read", "tasks.complete"]],
    ["read the tracker", ["approvals.decide", "tasks.complete"]],
  ] as const)(
    "has no overdue part when it may not %s",
    async (_missing, permissions) => {
      const served = serve();
      renderHome("APPROVER", { permissions });
      await screen.findByText("Pack the order for Synthetic Harbour Traders");
      expect(screen.queryByRole("region", { name: OVERDUE })).toBeNull();
      expect(askedForOverdue(served)).toBe(false);
    },
  );
});

describe("a role that manages settings and reads the audit trail", () => {
  it("has the health of its services large, then the rules, then the refused actions", async () => {
    serve();
    renderHome("SYSTEM_ADMIN", { permissions: HOLDING.settings });
    const section = await screen.findByRole("region", { name: REFUSED });
    expect(
      await within(section).findByRole("link", { name: REFUSAL }),
    ).toHaveAttribute("href", `/audit?event=${REFUSED_EVENT.id}`);
    await screen.findByText("Every service is up", { selector: ".home-lead" });
    expect(document.querySelectorAll(".home-lead")).toHaveLength(1);
    expect(
      screen
        .getAllByRole("heading", { level: 2 })
        .map((heading) => heading.textContent),
    ).toEqual(["System health", "Business rules", REFUSED]);
  });

  it("asks the server for the refused actions, and not for the overdue orders", async () => {
    const served = serve();
    renderHome("SYSTEM_ADMIN", { permissions: HOLDING.settings });
    await screen.findByText(REFUSAL);
    expect(askedForRefused(served)).toBe(true);
    expect(askedForOverdue(served)).toBe(false);
  });

  it("says in one line that nothing was refused", async () => {
    serveHome({ rules: RULES, refused: [] });
    renderHome("SYSTEM_ADMIN", { permissions: HOLDING.settings });
    const section = await screen.findByRole("region", { name: REFUSED });
    expect(
      await within(section).findByText("No refused actions"),
    ).not.toHaveClass("home-lead");
  });

  it("shows the error with its trace id inside the part when the actions cannot load", async () => {
    serveHome({ blockStatus: 500 });
    renderHome("SYSTEM_ADMIN", { permissions: HOLDING.settings });
    const section = await screen.findByRole("region", { name: REFUSED });
    expect(await within(section).findByRole("alert")).toHaveTextContent(
      "trace-home-1",
    );
  });

  it("says the role may not read the actions, inside the part, when the server refuses", async () => {
    serveHome({ blockStatus: 403 });
    renderHome("SYSTEM_ADMIN", { permissions: HOLDING.settings });
    const section = await screen.findByRole("region", { name: REFUSED });
    expect(
      await within(section).findByRole("heading", {
        name: "You do not have access to this",
      }),
    ).toBeVisible();
  });

  it("has no accessibility violation", async () => {
    serve();
    const { container } = renderHome("SYSTEM_ADMIN", {
      permissions: HOLDING.settings,
    });
    await screen.findByText(REFUSAL);
    await screen.findByText("Every service is up");
    await screen.findByText("Who approves");
    expect(await axeViolations(container)).toEqual([]);
  }, 60_000);

  it("has no refused part when it may not read the audit trail", async () => {
    const served = serve();
    renderHome("SYSTEM_ADMIN", { permissions: ["settings.manage"] });
    await screen.findByText("Every service is up");
    expect(screen.queryByRole("region", { name: REFUSED })).toBeNull();
    expect(askedForRefused(served)).toBe(false);
  });
});

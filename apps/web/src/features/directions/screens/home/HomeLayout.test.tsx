import { INBOX_ROLES, ROLES, type Role } from "@orderpilot/shared";
import { Compass } from "lucide-react";
import { screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { listActions, registerAction } from "@/lib/actions";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { repeatsPanel } from "./panelRepeats";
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
 * The order of Home for a team that has tasks, and where the shortcuts went.
 * The feedback on the proposal was that the layout looked nice but was not
 * easy to use: the overview first, then one list of work, and nothing said
 * twice.
 */
beforeAll(async () => {
  await loadHomeNamespaces();
});

beforeEach(() => {
  useSessionStore.setState({ status: "anonymous", session: null });
});

function serve(role: Role) {
  serveHome({
    tasks: [makeTask({ assigneeRole: role })],
    overdue: [OVERDUE_ORDER],
    refused: [REFUSED_EVENT],
    rules: RULES,
  });
}

describe("the order of Home for a team with tasks", () => {
  it.each(INBOX_ROLES)(
    "puts the numbers in the head, then the timeline and the flows, then Needs you, then the measures (%s)",
    async (role) => {
      serve(role);
      renderHome(role);
      await screen.findByRole("heading", { level: 2, name: "Needs you" });
      await screen.findByRole("heading", {
        level: 2,
        name: "Orders in each step",
      });
      const names = screen
        .getAllByRole("heading", { level: 2 })
        .map((heading) => heading.textContent);
      // Of the inbox roles only the approver has the overdue orders, directly
      // below Needs you. The five measures, where the role may read them,
      // are the last section.
      const overdue = role === "APPROVER";
      const measures = sessionFor(role).permissions.includes("insights.read");
      expect(names).toEqual([
        "Your numbers",
        "My timeline",
        "Orders in each step",
        "Needs you",
        ...(overdue ? ["Most overdue, by amount"] : []),
        ...(measures ? ["Spectra's five measures"] : []),
      ]);
    },
  );

  it("puts the numbers in the head and the flows beside the timeline, with Needs you on a row of its own", async () => {
    serve("SUPPORT");
    renderHome("SUPPORT");
    await screen.findByRole("heading", { level: 2, name: "My timeline" });
    const needs = screen.getByRole("region", { name: "Needs you" });
    const timeline = screen.getByRole("region", { name: "My timeline" });
    const flows = screen.getByRole("region", { name: "Orders in each step" });
    const numbers = screen.getByRole("region", { name: "Your numbers" });
    // The numbers sit in the head, beside the greeting, not in the pair.
    const head = numbers.closest("div.dx-home-head");
    if (!head) throw new Error("The numbers are not in the head");
    expect(head.contains(screen.getByRole("heading", { level: 1 }))).toBe(true);
    expect(head.querySelector("header")?.contains(numbers)).toBe(false);
    // Needs you is not inside the pair: it stands on a row of the page of its own.
    const pair = timeline.closest("div.lg\\:grid-cols-2");
    if (!pair) throw new Error("The timeline is not in a pair");
    expect(pair.contains(flows)).toBe(true);
    expect(pair.contains(numbers)).toBe(false);
    expect(pair.contains(needs)).toBe(false);
    // The head comes first, then the pair, then Needs you.
    expect(
      head.compareDocumentPosition(pair) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      pair.compareDocumentPosition(needs) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("does not say in a sentence how many wait: the numbers say it", async () => {
    serve("SUPPORT");
    renderHome("SUPPORT");
    await screen.findByRole("heading", { level: 2, name: "My timeline" });
    const timeline = screen.getByRole("region", { name: "My timeline" });
    await within(timeline).findByText(/^The last task is due /);
    expect(
      screen.queryByText(/is waiting for you|are waiting for you/),
    ).toBeNull();
    expect(screen.queryByText(/past (its|their) due time/)).toBeNull();
    expect(within(timeline).queryByText(/waiting/)).toBeNull();
  });
});

describe("the shortcuts", () => {
  it.each(ROLES)(
    "are not drawn for %s, because every one is already in its side panel",
    async (role) => {
      serve(role);
      renderHome(role);
      await screen.findByRole("heading", { level: 1 });
      await screen.findAllByRole("heading", { level: 2 });
      expect(
        screen.queryByRole("region", { name: "Shortcuts" }),
      ).not.toBeInTheDocument();
    },
  );

  it.each(ROLES)("leave nothing over for %s that the panel lacks", (role) => {
    const session = sessionFor(role);
    const left = listActions().filter(
      (action) =>
        action.quick &&
        action.id !== "orders.new" &&
        (action.permission === undefined ||
          session.permissions.includes(action.permission)) &&
        !repeatsPanel(session, action),
    );
    expect(left.map((action) => action.id)).toEqual([]);
  });

  describe("one the panel does not hold", () => {
    let remove: () => void = () => undefined;
    afterEach(() => {
      remove();
    });

    it("is still offered, alone", async () => {
      remove = registerAction({
        id: "test.elsewhere",
        label: "Somewhere the panel does not go",
        icon: Compass,
        quick: true,
        run: ({ navigate }) => {
          navigate("/nowhere-in-the-panel");
        },
      });
      serve("SUPPORT");
      renderHome("SUPPORT");
      const shortcuts = await screen.findByRole("region", {
        name: "Shortcuts",
      });
      expect(within(shortcuts).getAllByRole("button")).toHaveLength(1);
      expect(
        within(shortcuts).getByRole("button", {
          name: "Somewhere the panel does not go",
        }),
      ).toBeVisible();
    });
  });
});

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { HttpResponse, delay, http } from "msw";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { useSessionStore } from "@/stores/session";
import { axeViolations } from "@/test/axe";
import { server } from "@/test/server";
import {
  HIDDEN_PRICE,
  HOLDING,
  OVERDUE_ORDER,
  REFUSED_EVENT,
  RULES,
  leadSays,
  loadHomeNamespaces,
  renderHome,
  serveHome,
} from "./homeTestKit";

/**
 * What a role with no inbox has where the timeline would be, chosen by the
 * permissions the session holds: the overdue orders for a session that manages
 * no settings and reads no audit trail, the refused actions for one that reads
 * the audit trail only, the business rules for one that manages settings. The
 * system administrator has no inbox, so each test signs in as one and says what
 * they hold. The first of the list is the large thing of the page, and each
 * part has every state.
 */
beforeAll(async () => {
  await loadHomeNamespaces();
});

beforeEach(() => {
  useSessionStore.setState({ status: "anonymous", session: null });
});

const LATE = {
  ...OVERDUE_ORDER,
  orderNo: "SO-0046",
  customerName: "Vellamar Network Stores",
  status: { code: "sample-pay", label: "Waiting for payment" },
  overdue: { overdue: true, daysOverdue: 1, reason: "Late" },
};

describe("the overdue orders of a role without an inbox that neither manages settings nor reads the audit trail", () => {
  const NAME = "Overdue orders";

  it("has the order that is late the longest large, with where it stands, whose it is, its value and one button", async () => {
    const served = serveHome({ overdue: [OVERDUE_ORDER, LATE] });
    renderHome("SYSTEM_ADMIN", { permissions: HOLDING.tracker });
    const section = await screen.findByRole("region", { name: NAME });
    const lead = await within(section).findByText(
      leadSays("SO-0045 is 3 days late"),
    );
    expect(lead).toHaveClass("home-lead");
    for (const fact of [
      "Packing list differs from the PO",
      "Kandaleya Electronics (Pvt) Ltd",
      "USD 31,406.97",
    ]) {
      expect(within(section).getByText(fact)).toBeVisible();
    }
    expect(
      within(section).getByRole("link", { name: "Open order: SO-0045" }),
    ).toHaveAttribute("href", "/orders/SO-0045");
    // The tracker puts the most days late first by itself, so no other order is asked for.
    const asked = served.calls.filter((call) => call.includes("overdue=true"));
    expect(asked).toEqual([
      "GET /api/v1/tracker/orders?overdue=true&pageSize=5",
    ]);
  });

  it("lists the others as short lines, and links to all of them when there are more", async () => {
    serveHome({ overdue: [OVERDUE_ORDER, LATE], overdueTotal: 21 });
    renderHome("SYSTEM_ADMIN", { permissions: HOLDING.tracker });
    const section = await screen.findByRole("region", { name: NAME });
    const [line, ...others] = await within(section).findAllByRole("listitem");
    expect(others).toHaveLength(0);
    if (!line) throw new Error("No line");
    expect(
      within(line).getByRole("link", { name: "Vellamar Network Stores" }),
    ).toHaveAttribute("href", "/orders/SO-0046");
    expect(line.textContent).toBe(
      "Vellamar Network Stores1 day lateSO-0046 · Waiting for payment",
    );
    expect(
      within(section).getByRole("link", { name: "View all 21 samples" }),
    ).toHaveAttribute("href", "/orders?overdue=true");
  });

  it("draws the server's mask with its reason, and no figure, when the role's prices are hidden (#291)", async () => {
    serveHome({
      overdue: [{ ...OVERDUE_ORDER, amount: HIDDEN_PRICE }],
      overdueTotal: 1,
    });
    renderHome("SYSTEM_ADMIN", { permissions: HOLDING.tracker });
    const section = await screen.findByRole("region", { name: NAME });
    await within(section).findByText("Packing list differs from the PO");
    expect(
      within(section).getByRole("button", { name: /Hidden/ }),
    ).toHaveAccessibleDescription(
      "Hidden: prices are for roles that work with pricing",
    );
    expect(within(section).queryByText(/USD/)).toBeNull();
  });

  it("says one day in the singular, and has no value for an order without one", async () => {
    serveHome({ overdue: [{ ...LATE, amount: null }] });
    renderHome("SYSTEM_ADMIN", { permissions: HOLDING.tracker });
    const section = await screen.findByRole("region", { name: NAME });
    expect(
      await within(section).findByText(leadSays("SO-0046 is 1 day late")),
    ).toBeVisible();
    expect(section).not.toHaveTextContent("USD");
    // The page shows the one there is, so there is no way to more and no empty list.
    expect(within(section).queryByRole("link", { name: /^View/ })).toBeNull();
    expect(within(section).queryByRole("list")).toBeNull();
  });

  it("says no order is overdue, and does not ask for tasks it has none of", async () => {
    const served = serveHome({ overdue: [] });
    renderHome("SYSTEM_ADMIN", { permissions: HOLDING.tracker });
    expect(await screen.findByText("No order is overdue")).toHaveClass(
      "home-lead",
    );
    expect(screen.getByText("Every open order is on time.")).toBeVisible();
    expect(served.calls.some((call) => call.endsWith("/workflows/tasks"))).toBe(
      false,
    );
  });

  it("has its own shape while it loads", async () => {
    server.use(
      http.get("*/api/v1/*", async () => {
        await delay("infinite");
        return HttpResponse.json({});
      }),
    );
    renderHome("SYSTEM_ADMIN", { permissions: HOLDING.tracker });
    const section = await screen.findByRole("region", { name: NAME });
    expect(within(section).getByRole("status")).toHaveTextContent("Loading");
  });

  it("shows the error with its trace id and a retry when the orders cannot load", async () => {
    const served = serveHome({ blockStatus: 500 });
    renderHome("SYSTEM_ADMIN", { permissions: HOLDING.tracker });
    const alert = await within(
      await screen.findByRole("region", { name: NAME }),
    ).findByRole("alert");
    expect(alert).toHaveTextContent("trace-home-1");
    const before = served.calls.length;
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() => {
      expect(served.calls.length).toBeGreaterThan(before);
    });
  });

  it("says the role may not read the orders when the server refuses", async () => {
    serveHome({ blockStatus: 403 });
    renderHome("SYSTEM_ADMIN", { permissions: HOLDING.tracker });
    expect(
      await within(
        await screen.findByRole("region", { name: NAME }),
      ).findByRole("heading", {
        name: "You do not have access to this",
      }),
    ).toBeVisible();
  });

  it("has no accessibility violation", async () => {
    serveHome({ overdue: [OVERDUE_ORDER, LATE], overdueTotal: 21 });
    const { container } = renderHome("SYSTEM_ADMIN", {
      permissions: HOLDING.tracker,
    });
    await screen.findByText(leadSays("SO-0045 is 3 days late"));
    await screen.findByText("106 sample orders");
    expect(await axeViolations(container)).toEqual([]);
  }, 60_000);
});

describe("the refused actions of a role that reads the audit trail and does not manage settings", () => {
  const NAME = "Refused actions";
  const SECOND = {
    ...REFUSED_EVENT,
    sequence: 556,
    id: "00000000-0000-4000-8000-0000000000a2",
    summary: "Mei Tan was refused changing a role",
  };

  it("has the latest one large, with when it was and the button that opens it in the audit trail", async () => {
    serveHome({ refused: [REFUSED_EVENT, SECOND] });
    renderHome("SYSTEM_ADMIN", { permissions: HOLDING.auditOnly });
    const section = await screen.findByRole("region", { name: NAME });
    expect(
      await within(section).findByText(
        "Hafiz Rahman was refused viewing the audit trail",
      ),
    ).toHaveClass("home-lead");
    expect(within(section).getAllByText("1 hour ago")).toHaveLength(2);
    expect(
      within(section).getByRole("link", {
        name: /^Open: Hafiz Rahman was refused/,
      }),
    ).toHaveAttribute("href", `/audit?event=${REFUSED_EVENT.id}`);
    expect(
      within(section).getByRole("link", {
        name: "Mei Tan was refused changing a role",
      }),
    ).toHaveAttribute("href", `/audit?event=${SECOND.id}`);
  });

  it("links the whole list when more were refused than are shown", async () => {
    serveHome({});
    // Later handlers win, so this one answers before the kit's.
    server.use(
      http.get("*/api/v1/audit/events", () =>
        HttpResponse.json({
          data: [REFUSED_EVENT],
          meta: { page: 1, pageSize: 5, total: 54, mock: true },
        }),
      ),
    );
    renderHome("SYSTEM_ADMIN", { permissions: HOLDING.auditOnly });
    expect(
      await screen.findByRole("link", { name: "View all (54)" }),
    ).toHaveAttribute("href", "/audit?refusals=1");
  });

  it("says nothing was refused", async () => {
    serveHome({ refused: [] });
    renderHome("SYSTEM_ADMIN", { permissions: HOLDING.auditOnly });
    expect(await screen.findByText("No refused actions")).toHaveClass(
      "home-lead",
    );
  });

  it("shows the error with its trace id and a retry", async () => {
    serveHome({ blockStatus: 500 });
    renderHome("SYSTEM_ADMIN", { permissions: HOLDING.auditOnly });
    const alert = await within(
      await screen.findByRole("region", { name: NAME }),
    ).findByRole("alert");
    expect(alert).toHaveTextContent("trace-home-1");
    expect(
      within(alert).getByRole("button", { name: "Try again" }),
    ).toBeVisible();
  });
});

describe("the business rules of a role that manages settings", () => {
  const NAME = "Business rules";

  it("shows what Spectra confirmed beside what still waits, and leads nowhere", async () => {
    serveHome({ rules: RULES });
    renderHome("SYSTEM_ADMIN", { permissions: HOLDING.settings });
    const section = await screen.findByRole("region", { name: NAME });
    expect(await within(section).findByText("Who approves")).toBeVisible();
    expect(
      within(section).getByText(
        "Any one of three management approvers decides, after a coordinator routes it",
      ),
    ).toBeVisible();
    // The settled rule says so, with the date of the briefing; the open one still waits.
    expect(within(section).getByText("Confirmed 5 Nov")).toBeVisible();
    expect(within(section).getByText("Approval limits")).toBeVisible();
    expect(within(section).getByText("To confirm")).toBeVisible();
    // Each stays a setting: no line opens a screen, and nothing in it is a button.
    expect(within(section).queryAllByRole("link")).toHaveLength(0);
    expect(within(section).queryAllByRole("button")).toHaveLength(0);
  });

  it("says no rule is waiting", async () => {
    serveHome({ rules: [] });
    renderHome("SYSTEM_ADMIN", { permissions: HOLDING.settings });
    expect(await screen.findByText("No rule is waiting")).toBeVisible();
  });

  it("shows the error with its trace id and a retry", async () => {
    serveHome({ blockStatus: 500 });
    renderHome("SYSTEM_ADMIN", { permissions: HOLDING.settings });
    const alert = await within(
      await screen.findByRole("region", { name: NAME }),
    ).findByRole("alert");
    expect(alert).toHaveTextContent("trace-home-1");
  });
});

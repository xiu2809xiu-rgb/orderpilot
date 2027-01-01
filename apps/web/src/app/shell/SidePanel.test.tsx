import type { Permission, Role } from "@orderpilot/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Inbox } from "lucide-react";
import { HttpResponse, http } from "msw";
import { MemoryRouter } from "react-router";
import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { allFeatures } from "@/features/registry";
import { axeViolations } from "@/test/axe";
import { fakeMotion } from "@/test/fakeMotion";
import { sessionFor } from "@/test/fixtures";
import { server } from "@/test/server";
import { useSessionStore } from "@/stores/session";
import { loadShellOverlays } from "./overlays/preload";
import { PanelEntryRow } from "./PanelEntryRow";
import { SidePanel } from "./SidePanel";

beforeAll(async () => {
  await i18n.loadNamespaces([
    "common",
    "home",
    ...allFeatures.map((feature) => feature.namespace),
  ]);
  await loadShellOverlays();
});

function list(total: number) {
  return HttpResponse.json({
    data: [],
    meta: { page: 1, pageSize: 1, total },
  });
}

/** Counts the requests each list gets, and answers with a fixed total. */
function serve(totals: { tasks: number; exceptions: number }) {
  const calls = { tasks: 0, exceptions: 0 };
  server.use(
    http.get("*/api/v1/workflows/tasks", () => {
      calls.tasks += 1;
      return list(totals.tasks);
    }),
    http.get("*/api/v1/exceptions", () => {
      calls.exceptions += 1;
      return list(totals.exceptions);
    }),
  );
  return calls;
}

function renderIn(
  role: Role,
  ui: React.ReactNode = <SidePanel collapsed={false} />,
  path = "/",
  permissions?: readonly Permission[],
) {
  const session = sessionFor(role);
  useSessionStore
    .getState()
    .setSession(
      permissions ? { ...session, permissions: [...permissions] } : session,
    );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("the side panel", () => {
  it("groups a role's entries by what people are doing, and holds no Settings or Help row", () => {
    serve({ tasks: 0, exceptions: 0 });
    renderIn("SYSTEM_ADMIN");
    const nav = screen.getByRole("navigation", { name: "Main navigation" });
    const headings = within(nav)
      .getAllByRole("heading", { level: 2 })
      .map((h) => h.textContent);
    expect(headings).toEqual(["Work", "Control"]);
    expect(
      within(nav)
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual([
      "Home",
      "Users",
      "Roles",
      "Audit log",
      "Monitoring",
      "Connectors",
    ]);
    // Settings is the gear beside the account button, outside the menu.
    expect(within(nav).queryByRole("link", { name: "Settings" })).toBeNull();
    expect(screen.getByRole("link", { name: "Settings" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Help" })).toBeNull();
  });

  it("shows Orders once, and no row for the order tracker beside it", () => {
    serve({ tasks: 0, exceptions: 0 });
    renderIn("SUPPORT");
    const nav = screen.getByRole("navigation", { name: "Main navigation" });
    expect(
      within(nav)
        .getAllByRole("heading", { level: 2 })
        .map((h) => h.textContent),
    ).toEqual(["Work", "Master data"]);
    expect(within(nav).getAllByRole("link", { name: "Orders" })).toHaveLength(
      1,
    );
    expect(within(nav).getByRole("link", { name: "Orders" })).toHaveAttribute(
      "href",
      "/orders",
    );
    expect(within(nav).queryByText("Order tracker")).toBeNull();
    for (const name of ["Customers", "Vendors", "Items"]) {
      expect(within(nav).getByRole("link", { name })).toBeVisible();
    }
  });

  it("marks the open page and tells the Users and Roles tabs apart", () => {
    serve({ tasks: 0, exceptions: 0 });
    renderIn(
      "SYSTEM_ADMIN",
      <SidePanel collapsed={false} />,
      "/governance?tab=users",
    );
    expect(screen.getByRole("link", { name: "Users" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Roles" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("lets the mark of the open page glide to the page a person picks", async () => {
    serve({ tasks: 0, exceptions: 0 });
    const runs = fakeMotion();
    renderIn("SUPPORT");
    const link = screen.getByRole("link", { name: "Orders" });
    await waitFor(() => {
      expect(link.closest("[data-glides]")).not.toBeNull();
    });
    await userEvent.click(link);
    await waitFor(() => {
      expect(link).toHaveAttribute("data-glide", "on");
    });
    expect(runs.map((run) => run.entry)).toEqual([link, link]);
  });

  it("keeps Orders marked on an order", () => {
    serve({ tasks: 0, exceptions: 0 });
    renderIn("SUPPORT", <SidePanel collapsed={false} />, "/orders/SO-0001");
    expect(screen.getByRole("link", { name: "Orders" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("marks the Settings gear when Settings is the open page", () => {
    serve({ tasks: 0, exceptions: 0 });
    renderIn("SUPPORT", <SidePanel collapsed={false} />, "/settings");
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Home" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("puts the count in the link's name for work that waits", async () => {
    serve({ tasks: 4, exceptions: 12 });
    renderIn("SUPPORT");
    expect(
      await screen.findByRole("link", { name: /^My tasks\s*4\s*waiting$/ }),
    ).toHaveAttribute("href", "/workflows");
    expect(
      await screen.findByRole("link", { name: /^Exceptions\s*12\s*waiting$/ }),
    ).toHaveAttribute("href", "/exceptions?state=OPEN");
    // Entries that hold no waiting work have no number.
    expect(screen.getByRole("link", { name: "Orders" })).toBeVisible();
  });

  describe("the Settings gear, for a reviewer of profile pictures", () => {
    /** Answers the waiting-pictures list with a fixed total and counts the asks. */
    function servePictures(total: number) {
      const calls = { pictures: 0 };
      server.use(
        http.get("*/api/v1/profile-pictures", () => {
          calls.pictures += 1;
          return list(total);
        }),
      );
      return calls;
    }

    it("carries the number of pictures that wait, in its name and as a badge", async () => {
      serve({ tasks: 0, exceptions: 0 });
      servePictures(3);
      renderIn("SYSTEM_ADMIN");
      expect(
        await screen.findByRole("link", {
          name: "Settings, 3 profile pictures waiting",
        }),
      ).toHaveAttribute("href", "/settings");
    });

    it("shows no number when nothing waits", async () => {
      serve({ tasks: 0, exceptions: 0 });
      const calls = servePictures(0);
      renderIn("SYSTEM_ADMIN");
      await waitFor(() => {
        expect(calls.pictures).toBe(1);
      });
      expect(screen.getByRole("link", { name: "Settings" })).toBeVisible();
    });

    it("asks nothing of a role that may not review", async () => {
      serve({ tasks: 0, exceptions: 0 });
      const calls = servePictures(5);
      renderIn("SUPPORT");
      expect(screen.getByRole("link", { name: "Settings" })).toBeVisible();
      // Give a wrong request the time it would need to arrive.
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(calls.pictures).toBe(0);
    });
  });

  it("shows no number for an empty list", async () => {
    const calls = serve({ tasks: 0, exceptions: 0 });
    renderIn("SUPPORT");
    await waitFor(() => {
      expect(calls.tasks).toBe(1);
    });
    expect(screen.getByRole("link", { name: "My tasks" })).toBeVisible();
  });

  it("asks nothing about a list the role has no entry for", async () => {
    const calls = serve({ tasks: 9, exceptions: 9 });
    // The product manager has an inbox and no right to read exceptions. The
    // approver stood here until ADR 0058 step 4 gave it exceptions.read.
    renderIn("PRODUCT_MANAGER");
    expect(
      await screen.findByRole("link", { name: /^My tasks\s*9\s*waiting$/ }),
    ).toBeVisible();
    expect(screen.queryByRole("link", { name: /Exceptions/ })).toBeNull();
    expect(calls.exceptions).toBe(0);
  });

  it("makes no request for an entry without a count", async () => {
    const calls = serve({ tasks: 9, exceptions: 9 });
    renderIn(
      "SUPPORT",
      <PanelEntryRow
        entry={{
          id: "test.exceptions",
          module: "reports",
          label: "common:nav.home",
          to: "/exceptions",
          icon: Inbox,
        }}
        current={false}
        collapsed={false}
      />,
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(calls).toEqual({ tasks: 0, exceptions: 0 });
  });

  it("asks for the stored records alone, so a sample is never counted as work (#703)", async () => {
    const asked: string[] = [];
    const answer = ({ request }: { request: Request }) => {
      const url = new URL(request.url);
      asked.push(`${url.pathname}${url.search}`);
      return url.searchParams.get("source") === "stored" ? list(2) : list(99);
    };
    server.use(
      http.get("*/api/v1/workflows/tasks", answer),
      http.get("*/api/v1/exceptions", answer),
    );
    renderIn("SUPPORT");
    expect(
      await screen.findByRole("link", { name: /^My tasks\s*2\s*waiting$/ }),
    ).toBeVisible();
    expect(
      await screen.findByRole("link", { name: /^Exceptions\s*2\s*waiting$/ }),
    ).toBeVisible();
    expect(asked.sort()).toEqual([
      "/api/v1/exceptions?state=OPEN&source=stored&pageSize=1",
      "/api/v1/workflows/tasks?source=stored&pageSize=1",
    ]);
  });

  it("tells the approver how many SPRs wait, and opens those", async () => {
    serve({ tasks: 0, exceptions: 0 });
    const asked: string[] = [];
    server.use(
      http.get("*/api/v1/sprs", ({ request }) => {
        asked.push(new URL(request.url).search);
        return list(2);
      }),
    );
    renderIn("APPROVER");
    expect(
      await screen.findByRole("link", { name: /^SPRs\s*2\s*waiting$/ }),
    ).toHaveAttribute("href", "/sprs?state=with-approvers");
    expect(asked).toEqual(["?state=with-approvers&source=stored&pageSize=1"]);
  });

  it.each<Role>(["PRODUCT_MANAGER", "SUPPORT", "MANAGEMENT", "AUDITOR"])(
    "gives %s the whole list of SPRs, and asks for no number",
    async (role) => {
      serve({ tasks: 0, exceptions: 0 });
      let asked = 0;
      server.use(
        http.get("*/api/v1/sprs", () => {
          asked += 1;
          return list(2);
        }),
      );
      renderIn(role);
      expect(screen.getByRole("link", { name: "SPRs" })).toHaveAttribute(
        "href",
        "/sprs",
      );
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(asked).toBe(0);
    },
  );

  it("keeps the menu up when a count fails", async () => {
    server.use(
      http.get("*/api/v1/workflows/tasks", () =>
        HttpResponse.json(
          { error: { code: "INTERNAL_ERROR" } },
          { status: 500 },
        ),
      ),
      http.get("*/api/v1/exceptions", () => list(0)),
    );
    renderIn("SUPPORT");
    expect(await screen.findByRole("link", { name: "My tasks" })).toBeVisible();
  });

  it("keeps the signed-in person at the foot, and opens the account menu from the person", async () => {
    const user = userEvent.setup();
    serve({ tasks: 0, exceptions: 0 });
    renderIn("SUPPORT");
    const person = screen.getByRole("button", { name: /^Account menu/ });
    // The name and the role are what a person reads, so they are in the name too.
    expect(person).toHaveAccessibleName(/Mei Tan/);
    expect(person).toHaveAccessibleName(/Support/);
    await user.click(person);
    expect(
      await screen.findByRole("menuitem", { name: "Sign out" }),
    ).toBeVisible();
    expect(screen.getByRole("menuitem", { name: "Settings" })).toHaveAttribute(
      "href",
      "/settings",
    );
  });

  it("puts the gear after the account button, beside it and not inside it", () => {
    serve({ tasks: 0, exceptions: 0 });
    renderIn("SUPPORT");
    const person = screen.getByRole("button", { name: /^Account menu/ });
    const gear = screen.getByRole("link", { name: "Settings" });
    // A link in a button is invalid, and the inner one could not be reached.
    expect(person.contains(gear)).toBe(false);
    expect(gear.parentElement).toBe(person.parentElement);
    expect(
      person.compareDocumentPosition(gear) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(gear).toHaveClass("dx-gear");
    expect(gear).toHaveTextContent("");
  });

  it("names the gear in a tooltip on keyboard focus, even with the panel open", async () => {
    const user = userEvent.setup();
    serve({ tasks: 0, exceptions: 0 });
    renderIn("SUPPORT");
    await user.tab();
    const gear = screen.getByRole("link", { name: "Settings" });
    gear.focus();
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Settings");
  });

  it("keeps every name for a screen reader when it is a rail", () => {
    serve({ tasks: 0, exceptions: 0 });
    renderIn("SUPPORT", <SidePanel collapsed />);
    for (const name of ["Home", "My tasks", "Orders", "Settings"]) {
      expect(screen.getByRole("link", { name })).toBeInTheDocument();
    }
    expect(
      screen.getByRole("button", { name: /^Account menu/ }),
    ).toHaveAccessibleName(/Mei Tan/);
  });

  it("has no accessibility violations with counts showing", async () => {
    serve({ tasks: 4, exceptions: 120 });
    const { container } = renderIn("SUPPORT");
    await screen.findByRole("link", { name: /^Exceptions\s*99\+\s*waiting$/ });
    expect(await axeViolations(container)).toEqual([]);
  });
});

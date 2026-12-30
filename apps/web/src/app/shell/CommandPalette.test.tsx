import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "i18next";
import { Plus } from "lucide-react";
import { must } from "@/test/must";
import { MemoryRouter } from "react-router";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { allFeatures } from "@/features/registry";
import { registerAction } from "@/lib/actions";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { CommandPalette } from "./CommandPalette";

const added: (() => void)[] = [];

beforeAll(async () => {
  await i18n.loadNamespaces(
    allFeatures
      .map((feature) => feature.namespace)
      .concat("common", "record-tabs", "settings"),
  );
});

afterEach(() => {
  added.splice(0).forEach((remove) => {
    remove();
  });
  useSessionStore.setState({ status: "booting", session: null });
});

function open(role: Parameters<typeof sessionFor>[0] = "SYSTEM_ADMIN") {
  useSessionStore.getState().setSession(sessionFor(role));
  return render(
    <MemoryRouter>
      <CommandPalette open onOpenChange={() => undefined} />
    </MemoryRouter>,
  );
}

describe("command palette", () => {
  it("lists the pages above the actions, and does not crash without cmdk's wrapper", async () => {
    open();
    await screen.findByRole("combobox");
    const groups = screen.getAllByRole("group");
    expect(within(must(groups[0])).getByText("Home")).toBeInTheDocument();
    expect(
      within(must(groups[1])).getByText("Use the dark theme"),
    ).toBeInTheDocument();
  });

  it("runs an action a feature registered", async () => {
    const run = vi.fn();
    added.push(
      registerAction({
        id: "test.upload",
        label: "Upload PO",
        icon: Plus,
        keywords: ["purchase order", "new"],
        run,
      }),
    );
    open();
    await userEvent.type(await screen.findByRole("combobox"), "purchase");
    await userEvent.click(screen.getByRole("option", { name: /Upload PO/ }));
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("hides an action the session has no permission for", async () => {
    added.push(
      registerAction({
        id: "test.users",
        label: "Disable a user",
        icon: Plus,
        permission: "users.manage",
        run: () => undefined,
      }),
    );
    const { unmount } = open("SUPPORT");
    await screen.findByRole("combobox");
    expect(screen.queryByRole("option", { name: /Disable a user/ })).toBeNull();
    unmount();
    open("SYSTEM_ADMIN");
    expect(
      await screen.findByRole("option", { name: /Disable a user/ }),
    ).toBeInTheDocument();
  });

  it("goes to the side panel's places, in its order, and to no planned screen", async () => {
    open("WAREHOUSE");
    await screen.findByRole("combobox");
    const goTo = within(
      screen.getByRole("group", { name: "Go to" }),
    ).getAllByRole("option");
    expect(goTo.map((o) => o.textContent)).toEqual([
      "Home",
      "My tasks",
      // One Orders place: the tracker's list is part of it.
      "Orders",
      "Exceptions",
      "Customers",
      "Vendors",
      "Items",
      "Settings",
      "Help and words",
    ]);
  });

  it("offers each system admin place and no planned one", async () => {
    open("SYSTEM_ADMIN");
    await screen.findByRole("combobox");
    const goTo = within(
      screen.getByRole("group", { name: "Go to" }),
    ).getAllByRole("option");
    expect(goTo.map((o) => o.textContent)).toEqual([
      "Home",
      "Users",
      "Roles",
      "Audit log",
      "Monitoring",
      "Connectors",
      "Settings",
      "Help and words",
    ]);
  });

  it("says in its box what it searches", async () => {
    open("SUPPORT");
    expect(await screen.findByRole("combobox")).toHaveAttribute(
      "placeholder",
      "Search orders, customers, vendors, items or pages",
    );
  });

  it("explains the keys in its help", async () => {
    open();
    const help = await screen.findByRole("list", {
      name: "Keyboard shortcuts",
    });
    expect(help).toHaveTextContent("search this list");
    expect(help).toHaveTextContent("start a new record");
  });
});

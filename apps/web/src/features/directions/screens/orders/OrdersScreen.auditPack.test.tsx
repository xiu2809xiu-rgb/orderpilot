import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Role } from "@orderpilot/shared";
import i18n from "@/i18n";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import OrdersScreen from "./OrdersScreen";
import { loadNamespaces, renderAt, stubApi } from "./ordersTestKit";

beforeAll(async () => {
  await loadNamespaces();
  await i18n.loadNamespaces(["audit-packs", "form"]);
  // The first press fetches the dialog. Loaded here, so that a slow disk is
  // not taken for a fault.
  await import("@/features/audit-packs/AuditPackDialog");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The Orders list as a role sees it, with its More menu open. */
async function moreOf(role: Role) {
  useSessionStore.setState({ status: "active", session: sessionFor(role) });
  const calls = stubApi();
  const user = userEvent.setup();
  renderAt(<OrdersScreen />, "/orders");
  await screen.findAllByRole("link", { name: /^SO-[\w-]+$/ });
  const more = screen.getByRole("button", { name: "More" });
  await user.click(more);
  return { user, calls, more, menu: await screen.findByRole("menu") };
}

describe("an audit pack from the Orders list", () => {
  it.each(["SUPPORT", "FINANCE"] as const)(
    "is offered to %s, and asks whose papers it is to hold",
    async (role) => {
      const { user, calls, more, menu } = await moreOf(role);
      await user.click(
        within(menu).getByRole("menuitem", { name: "Audit pack" }),
      );
      const dialog = await screen.findByRole("dialog", { name: "Audit pack" });
      expect(
        within(dialog).getByRole("radiogroup", { name: "Papers of" }),
      ).toBeVisible();
      // Nothing is chosen for them, so nothing is looked for.
      expect(calls.filter((call) => call.includes("/audit-packs"))).toEqual([]);

      await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(more).toHaveFocus();
      });
    },
  );

  it("is not offered to a role that may not make one", async () => {
    const { menu } = await moreOf("WAREHOUSE");
    expect(within(menu).getByRole("menuitem", { name: "Print" })).toBeVisible();
    expect(
      within(menu).queryByRole("menuitem", { name: "Audit pack" }),
    ).toBeNull();
  });
});

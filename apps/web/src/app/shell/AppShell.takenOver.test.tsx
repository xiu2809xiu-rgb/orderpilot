import type { Role } from "@orderpilot/shared";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
// The code of the pages below, so that no test waits for it to arrive.
import "@/app/pages/SettingsPage";
import "@/features/directions/screens/home/HomeScreen";
import "@/features/orders/OrderRoute";
import { draftDetail, NEW_ORDER_NO } from "@/features/orders/orderTestKit";
import { allFeatures } from "@/features/registry";
import i18n from "@/i18n";
import { apiClient } from "@/lib/api/instance";
import { json, sessionFor } from "@/test/fixtures";
import { renderApp } from "@/test/render";

// One browser with two tabs: this one is Support's, and somebody signs in at
// the other. All that a tab sees of that is another cookie.

const ORDER = `/orders/${NEW_ORDER_NO}`;
const SUPPORT = sessionFor("SUPPORT").user.id;
const quantity = () =>
  screen.findByRole("textbox", { name: "Quantity, line 1" });
const button = (name: string) => screen.getByRole("button", { name });

let cookies = 1;

/** Opens the page as Support. `signInElsewhere` is a sign-in at the other tab. */
function supportOpens(path: string) {
  const view = renderApp(path, {
    session: sessionFor("SUPPORT"),
    answer: (route) =>
      route === `GET ${ORDER}` ? json(200, { data: draftDetail() }) : undefined,
  });
  /** Every request of the tab, as "METHOD address". */
  const sent = () =>
    (view.fetch.mock.calls as unknown as [string, RequestInit?][]).map(
      ([url, init]) => `${init?.method ?? "GET"} ${url.replace("/api/v1", "")}`,
    );
  return {
    ...view,
    signInElsewhere: (role: Role) => {
      cookies += 1;
      document.cookie = `op_csrf=csrf-token-${String(cookies)}`;
      view.state.session = sessionFor(role);
    },
    sent,
    /** Those that may change something. */
    changes: () => sent().filter((request) => !request.startsWith("GET ")),
  };
}

/** The message that says whose tab this is now. It is read out at once. */
async function saysWhose(title: string) {
  const message = await screen.findByText(title);
  const region = message.closest("[aria-live]");
  expect(region).toHaveAttribute("aria-live", "assertive");
  expect(region).toHaveTextContent(
    "Another tab signed in, and all tabs share one sign-in. Nothing you pressed here since then was sent.",
  );
}

beforeAll(async () => {
  await i18n.loadNamespaces([
    "common",
    "components",
    "document-form",
    "form",
    "linesGrid",
    "list-page",
    ...allFeatures.map((feature) => feature.namespace),
  ]);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a tab that is left open, when somebody else signs in at another", () => {
  it("sends nothing that is pressed in it, and keeps what was typed for the one who typed it", async () => {
    const user = userEvent.setup();
    const { signInElsewhere, changes, router } = supportOpens(ORDER);
    const box = await quantity();
    // A page that opens takes the keyboard from nobody.
    expect(document.body).toHaveFocus();
    await user.clear(box);
    await user.type(box, "5");
    signInElsewhere("FINANCE");
    await user.click(button("Save"));

    await saysWhose("You are now Grace Ong, Finance");
    expect(changes()).toEqual([]);
    // One order's page stays, as after a change of role, and shows nothing of what was typed.
    expect(router.state.location.pathname).toBe(ORDER);
    await waitFor(() => {
      expect(screen.queryByDisplayValue("5")).toBeNull();
    });
    expect(screen.getByRole("main")).toHaveFocus();

    // Theirs again, and so is the draft.
    signInElsewhere("SUPPORT");
    await act(() => apiClient.catchUp());
    await saysWhose("You are now Mei Tan, Support");
    expect(await quantity()).toHaveValue("5");
    expect(screen.getByText(/Draft restored/)).toBeVisible();
    expect(
      Object.keys(localStorage).filter((key) => key.includes(".order.")),
    ).toEqual([`op.draft.${SUPPORT}.order.${NEW_ORDER_NO}`]);
  });

  it("leaves the keyboard where it is when that is outside the page", async () => {
    const { signInElsewhere } = supportOpens(ORDER);
    await quantity();
    const search = screen.getByRole("button", { name: /Search or jump to/ });
    act(() => {
      search.focus();
    });
    signInElsewhere("FINANCE");
    await act(() => apiClient.catchUp());

    await saysWhose("You are now Grace Ong, Finance");
    expect(search).toHaveFocus();
  });

  it("closes a question that is still open in it", async () => {
    const user = userEvent.setup();
    const { signInElsewhere, changes } = supportOpens(ORDER);
    await quantity();
    await user.click(button("Void"));
    const question = await screen.findByRole("dialog", {
      name: "Void this draft?",
    });
    await user.type(within(question).getByRole("textbox"), "Entered twice");
    // Somebody who may void the order as well, so that only the change of person closes it.
    signInElsewhere("PRODUCT_MANAGER");
    await act(() => apiClient.catchUp());

    await saysWhose("You are now Priya Nair, Product manager");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(changes()).toEqual([]);
  });

  it("goes Home from any other page, and asks for everything as the new person", async () => {
    const { signInElsewhere, router, sent } = supportOpens("/settings");
    await screen.findByRole("heading", { name: "Settings" });
    const asked = () =>
      sent().filter((request) => request === "GET /auth/me").length;
    const before = asked();
    signInElsewhere("WAREHOUSE");
    await act(() => apiClient.catchUp());

    await saysWhose("You are now Hafiz Rahman, Warehouse");
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/");
    });
    expect(asked()).toBe(before + 1);
    expect(sent()).not.toContain("POST /auth/refresh");
  });

  describe("after its own session was over", () => {
    const signInDialog = () =>
      screen.queryByRole("dialog", { name: "Your session ended" });

    /** Support has typed 5. Then they sign out at the other tab, and this one finds its session over. */
    async function leftUnderTheDialog() {
      const user = userEvent.setup();
      const view = supportOpens(ORDER);
      const box = await quantity();
      await user.clear(box);
      await user.type(box, "5");
      view.state.session = null;
      document.cookie = "op_csrf=; Max-Age=0";
      await act(() => apiClient.catchUp());
      await waitFor(() => {
        expect(signInDialog()).toBeVisible();
      });
      return view;
    }

    it("comes back as it was left when the same person signs in again at the other", async () => {
      const { signInElsewhere, sent } = await leftUnderTheDialog();
      const asked = () =>
        sent().filter((request) => request === `GET ${ORDER}`).length;
      const before = asked();
      signInElsewhere("SUPPORT");
      await act(() => apiClient.catchUp());

      await waitFor(() => {
        expect(signInDialog()).toBeNull();
      });
      expect(await quantity()).toHaveValue("5");
      await waitFor(() => {
        expect(asked()).toBe(before + 1);
      });
      expect(screen.queryByText(/^You are now/)).toBeNull();
    });

    it("becomes somebody else's when they sign in at the other", async () => {
      const { signInElsewhere, router } = await leftUnderTheDialog();
      signInElsewhere("FINANCE");
      await act(() => apiClient.catchUp());

      await saysWhose("You are now Grace Ong, Finance");
      expect(signInDialog()).toBeNull();
      expect(router.state.location.pathname).toBe(ORDER);
      await waitFor(() => {
        expect(screen.queryByDisplayValue("5")).toBeNull();
      });
      await waitFor(() => {
        expect(screen.getByRole("main")).toHaveFocus();
      });
    });
  });

  it("says nothing when it was the same person who signed in again", async () => {
    const user = userEvent.setup();
    const { signInElsewhere, changes } = supportOpens(ORDER);
    const box = await quantity();
    await user.clear(box);
    await user.type(box, "5");
    signInElsewhere("SUPPORT");
    await user.click(button("Save"));

    await waitFor(() => {
      expect(changes()).toEqual([`PATCH ${ORDER}`]);
    });
    expect(screen.queryByText(/^You are now/)).toBeNull();
    expect(await quantity()).toHaveValue("5");
  });
});

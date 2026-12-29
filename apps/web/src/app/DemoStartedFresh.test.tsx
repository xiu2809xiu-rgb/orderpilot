import { authRoutes } from "@orderpilot/shared";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it } from "vitest";
import { apiClient } from "@/lib/api/instance";
import { draftKey } from "@/lib/draft-keys";
import { queryClient } from "@/lib/query";
import { useSessionStore } from "@/stores/session";
import { axeViolations } from "@/test/axe";
import { errorBody, json, sessionFor } from "@/test/fixtures";
import { renderApp } from "@/test/render";

// The home page is a lazy route. Loading it here keeps its first import, which
// is slow on a busy machine, out of the five seconds a test waits for the page.
beforeAll(async () => {
  await import("@/features/directions/screens/home/HomeScreen");
}, 60_000);

const HOME = /^Good (morning|afternoon|evening), /;

/** Home is open when the demo goes back to its sample data, and the page asks something. */
async function openWhenItStartsFresh() {
  const support = sessionFor("SUPPORT");
  const app = renderApp("/?from=mail", { session: support });
  await screen.findByRole("heading", { name: HOME });
  app.state.answer = (route) =>
    route === "POST /auth/refresh" || route === "GET /auth/me"
      ? json(
          401,
          errorBody(
            route === "GET /auth/me" ? "UNAUTHENTICATED" : "DEMO_RESET",
          ),
        )
      : undefined;
  await act(async () => {
    await apiClient.call(authRoutes.me).catch(() => undefined);
  });
  const dialog = await screen.findByRole("dialog", {
    name: "The demo started fresh",
  });
  return { ...app, dialog, support };
}

describe("a demo that goes back to its sample data under an open page", () => {
  it("says what happened, and has one button and no sign-in form", async () => {
    const user = userEvent.setup();
    const { dialog } = await openWhenItStartsFresh();
    expect(dialog).toHaveAccessibleDescription(
      "It goes back to its sample data every night, so what was entered before is gone.",
    );
    const only = within(dialog).getByRole("button");
    expect(only).toHaveAccessibleName("Sign in again");
    expect(only).toHaveFocus();
    expect(within(dialog).queryByRole("textbox")).toBeNull();
    expect(await axeViolations(dialog)).toEqual([]);
    // The page under it is of records that are gone, so there is no way back to it.
    await user.keyboard("{Escape}");
    expect(dialog).toBeInTheDocument();
  });

  it("leads to the sign-in page and keeps nothing of the one who was here", async () => {
    const user = userEvent.setup();
    const { dialog, router, state, support } = await openWhenItStartsFresh();
    const finance = sessionFor("FINANCE").user.id;
    localStorage.setItem(draftKey(support.user.id, "orders.new"), "typed");
    localStorage.setItem(draftKey(finance, "orders.new"), "somebody else's");
    queryClient.setQueryData(["order", "SO-20261229-0001"], { gone: true });

    await user.click(within(dialog).getByRole("button"));

    await screen.findByRole("heading", { name: "Sign in to OrderPilot" });
    await waitFor(() => {
      // Not "?next=": the page of before may be about a record that is gone.
      expect(router.state.location).toMatchObject({
        pathname: "/login",
        search: "",
      });
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      localStorage.getItem(draftKey(support.user.id, "orders.new")),
    ).toBeNull();
    expect(localStorage.getItem(draftKey(finance, "orders.new"))).toBe(
      "somebody else's",
    );
    expect(
      queryClient.getQueryData(["order", "SO-20261229-0001"]),
    ).toBeUndefined();

    state.answer = () => undefined;
    await user.click(await screen.findByRole("button", { name: /Support/ }));
    await screen.findByRole("heading", { name: HOME });
    expect(router.state.location.pathname).toBe("/");
    expect(useSessionStore.getState().startedFresh).toBe(false);
  });
});

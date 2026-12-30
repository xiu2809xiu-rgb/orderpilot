import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { useToastStore } from "@/components/common/toast";
import i18n from "@/i18n";
import { adoptRenewed } from "@/lib/api/adopt-session";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { useTakenOver } from "./useTakenOver";

beforeAll(async () => {
  await i18n.loadNamespaces(["common"]);
});

beforeEach(() => {
  useSessionStore.setState({
    status: "active",
    session: sessionFor("SUPPORT"),
  });
});

function Shell() {
  const [drawing, setDrawing] = useState(0);
  useTakenOver(() => {
    setDrawing((number) => number + 1);
  });
  return (
    <main key={drawing}>
      <Outlet />
    </main>
  );
}

/** What a dialog or a form keeps for itself: only a page that is drawn anew loses it. */
function Reason() {
  const [text, setText] = useState("");
  return (
    <label>
      Reason
      <input
        value={text}
        onChange={(event) => {
          setText(event.target.value);
        }}
      />
    </label>
  );
}

describe("a tab that goes to somebody else", () => {
  it("draws its page anew at once, also when Home is slow to come", async () => {
    const user = userEvent.setup();
    const router = createMemoryRouter(
      [
        {
          path: "/",
          Component: Shell,
          children: [
            // Its code never arrives.
            { index: true, lazy: () => new Promise<never>(() => undefined) },
            { path: "tasks", Component: Reason },
          ],
        },
      ],
      { initialEntries: ["/tasks"] },
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    await user.type(screen.getByLabelText("Reason"), "Entered twice");

    await act(async () => {
      adoptRenewed(sessionFor("FINANCE"));
      await Promise.resolve();
    });

    expect(router.state.navigation.location?.pathname).toBe("/");
    expect(router.state.location.pathname).toBe("/tasks");
    expect(screen.getByLabelText("Reason")).toHaveValue("");
    expect(
      useToastStore
        .getState()
        .items.map(({ kind, message }) => [kind, message]),
    ).toEqual([["error", "You are now Grace Ong, Finance"]]);
  });
});

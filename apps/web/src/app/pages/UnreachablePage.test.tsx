import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import { App } from "@/app/App";
import { createTestRouter } from "@/app/router";
import * as auth from "@/lib/api/auth";
import { ApiError, NetworkError } from "@/lib/api/errors";
import { apiClient } from "@/lib/api/instance";
import { useSessionStore } from "@/stores/session";
import { axeViolations } from "@/test/axe";
import { mockApi, sessionFor } from "@/test/fixtures";
import { resetApp } from "@/test/render";
import { UnreachablePage } from "./UnreachablePage";

const TITLE = "OrderPilot cannot be reached";

afterEach(() => {
  vi.restoreAllMocks();
  resetApp();
});

/** The whole app at an address, for somebody who was signed in, with a network that is cut until the test mends it. */
function openWithoutNetwork(path: string) {
  resetApp();
  const api = mockApi({ session: sessionFor("SUPPORT") });
  const network = { up: false };
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    network.up
      ? api.fetch(input, init)
      : Promise.reject(new TypeError("Failed to fetch")),
  );
  document.cookie = "op_csrf=csrf-token-1";
  apiClient.markSessionStarted();
  // The tries at the start take seven seconds. The test does not sit them out.
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const router = createTestRouter([path]);
  render(<App router={router} />);
  return { network, router };
}

describe("opening the app while the network is cut", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(["/settings", "/login?next=%2Fsettings"])(
    "says so at %s instead of asking for a sign-in, and opens the page on Try again",
    async (address) => {
      const { network, router } = openWithoutNetwork(address);
      await act(() => vi.advanceTimersByTimeAsync(8_000));
      expect(
        await screen.findByRole("heading", { level: 1, name: TITLE }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("heading", { name: "Sign in to OrderPilot" }),
      ).toBeNull();
      expect(
        router.state.location.pathname + router.state.location.search,
      ).toBe(address);

      network.up = true;
      vi.useRealTimers();
      await userEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(
        await screen.findByRole("heading", { level: 1, name: "Settings" }),
      ).toBeInTheDocument();
      expect(router.state.location.pathname).toBe("/settings");
    },
    20_000,
  );
});

describe("the page itself", () => {
  function show(problem: unknown) {
    useSessionStore.getState().setUnreachable(problem);
    return render(<UnreachablePage />);
  }

  it("says what went wrong, names the trace id, and that nobody was signed out", () => {
    show(new ApiError("INTERNAL_ERROR", "boom", 500, "trace-away-1"));
    expect(
      screen.getByText(/This has not signed you out\./),
    ).toBeInTheDocument();
    expect(screen.getByText(/^The server had a problem\./)).toBeInTheDocument();
    expect(screen.getByText("trace-away-1")).toBeInTheDocument();
  });

  it("shows no trace id when there is none", () => {
    show(new Error("plain"));
    expect(screen.getByText("Something went wrong.")).toBeInTheDocument();
    expect(screen.queryByText("Trace ID")).toBeNull();
  });

  it("shows that it is trying, takes one press at a time, and says when it still does not work", async () => {
    const user = userEvent.setup();
    let answer: () => void = () => undefined;
    const again = vi.spyOn(auth, "openAgain").mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          answer = resolve;
        }),
    );
    show(new NetworkError("no answer", "trace-away-2"));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();

    await user.click(screen.getByRole("button", { name: "Try again" }));
    const busy = screen.getByRole("button", { name: "Trying again" });
    expect(busy).toHaveAttribute("aria-busy", "true");
    // The keyboard keeps its place, and a second press asks nothing more.
    expect(busy).toHaveFocus();
    await user.click(busy);
    expect(again).toHaveBeenCalledTimes(1);

    act(() => {
      answer();
    });
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(
        "Tried again, and it still does not work.",
      );
    });
    expect(screen.getByRole("button", { name: "Try again" })).toHaveFocus();
  });

  it("has nothing for axe to find", async () => {
    const { container } = show(new NetworkError("no answer", "trace-away-3"));
    expect(await axeViolations(container)).toEqual([]);
  });
});

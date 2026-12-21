import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import OrdersScreen from "./OrdersScreen";
import { loadNamespaces, nth, renderAt, stubApi } from "./ordersTestKit";

const printed = vi.hoisted(() => ({
  signal: undefined as AbortSignal | undefined,
  finish: undefined as (() => void) | undefined,
}));

vi.mock("@/components/list-page/printDocument", () => ({
  onePage: () => ({}),
  printRows: ({
    signal,
    onProgress,
  }: {
    signal: AbortSignal;
    onProgress: (done: number, total: number) => void;
  }) => {
    printed.signal = signal;
    onProgress(200, 1000);
    return new Promise<void>((resolve) => {
      printed.finish = resolve;
    });
  },
}));

beforeAll(loadNamespaces);

beforeEach(() => {
  printed.signal = undefined;
  printed.finish = undefined;
  useSessionStore.setState({
    status: "active",
    session: sessionFor("SUPPORT"),
  });
});

const PROGRESS = "Preparing 200 of 1,000 rows";

describe("Print on the Orders list", () => {
  it("is not cancelled when a row is ticked and More steps aside, and it finishes", async () => {
    stubApi();
    const user = userEvent.setup();
    renderAt(<OrdersScreen />, "/orders");
    await screen.findAllByRole("link", { name: /^SO-[\w-]+$/ });
    await user.click(screen.getByRole("button", { name: "More" }));
    await user.click(await screen.findByRole("menuitem", { name: "Print" }));
    expect(await screen.findByText(PROGRESS)).toBeVisible();

    const rows = within(nth(screen.getAllByRole("table"), 0))
      .getAllByRole("row")
      .slice(1);
    await user.click(
      within(nth(rows, 0)).getByRole("checkbox", { name: /^Select SO-/ }),
    );
    expect(screen.queryByRole("button", { name: "More" })).toBeNull();
    expect(printed.signal?.aborted).toBe(false);
    expect(screen.getByText(PROGRESS)).toBeVisible();

    await act(async () => {
      printed.finish?.();
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.queryByText(PROGRESS)).toBeNull();
    });
    expect(printed.signal?.aborted).toBe(false);
  });
});

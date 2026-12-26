import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { allFeatures } from "@/features/registry";
import i18n from "@/i18n";
import { sessionFor } from "@/test/fixtures";
import { renderApp } from "@/test/render";
import { result, serveSpark, thread } from "./sparkTestKit";

// These run in the real shell and its real route tree: Spark is mounted by
// AppShell, so a page that moves must not take it down.
const TEXT = "Order SO-20261210-0001 holds item I-0025.";
const SOURCES = [
  { kind: "order", id: "SO-20261210-0001", label: "Order SO-20261210-0001" },
  { kind: "item", id: "I-0025", label: "Item I-0025, Monitor" },
] as const;

/** Reduced motion, so the answer is whole at once, and a phone width when asked. */
function screenIs(phone: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("reduce") || (phone && query.includes("39.99rem")),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
  }));
}

async function openedWithAnswer(phone: boolean) {
  screenIs(phone);
  // The shell's fake API knows nothing of Spark: its calls go to the test's own server.
  const real = globalThis.fetch;
  serveSpark({
    ask: (question) =>
      HttpResponse.json(
        {
          data: result(question, {
            text: TEXT,
            sources: [...SOURCES],
          }),
        },
        { status: 201 },
      ),
  });
  const view = renderApp("/settings", { session: sessionFor("SUPPORT") });
  const shell = globalThis.fetch;
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    String(input instanceof Request ? input.url : input).includes("/spark")
      ? real(input, init)
      : shell(input, init),
  );
  await screen.findByRole("heading", { level: 1, name: "Settings" });
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Spark" }));
  const dialog = await screen.findByRole("dialog", { name: "Spark" });
  await user.type(
    within(dialog).getByRole("textbox", { name: "Ask Spark" }),
    "Which order?{Enter}",
  );
  await thread(dialog).findByText(/holds item/u);
  return { ...view, user, dialog };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Spark while the page moves", () => {
  beforeAll(async () => {
    await i18n.loadNamespaces([
      "common",
      "directions-spark",
      "directions-parts",
      ...allFeatures.map((feature) => feature.namespace),
    ]);
  });

  it("stays open, with its conversation and the focus on the link, after a click on a number in the text", async () => {
    const { router, user, dialog } = await openedWithAnswer(false);
    const link = within(
      must(dialog.querySelector<HTMLElement>(".spark-rich p")),
    ).getByRole("link", { name: "I-0025" });
    await user.click(link);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/master-data/items/I-0025");
    });
    expect(screen.getByRole("dialog", { name: "Spark" })).toBeVisible();
    expect(thread(dialog).getByText(/holds item/u)).toBeVisible();
    expect(link).toHaveFocus();
  });

  it("stays open after Enter on a source chip, and keeps the focus there", async () => {
    const { router, user, dialog } = await openedWithAnswer(false);
    const chip = within(dialog).getByRole("link", {
      name: /Order SO-20261210-0001/u,
    });
    chip.focus();
    await user.keyboard("{Enter}");
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/orders/SO-20261210-0001");
    });
    expect(screen.getByRole("dialog", { name: "Spark" })).toBeVisible();
    expect(chip).toHaveFocus();
  });

  it("leaves a maximised panel to show the page, and stays open", async () => {
    const { router, user, dialog } = await openedWithAnswer(false);
    await user.click(
      within(dialog).getByRole("button", { name: "Maximise Spark" }),
    );
    expect(dialog).toHaveAttribute("data-maximised", "true");
    await user.click(
      within(dialog).getByRole("link", { name: /Item I-0025/u }),
    );
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/master-data/items/I-0025");
    });
    expect(dialog).toHaveAttribute("data-maximised", "false");
    expect(screen.getByRole("dialog", { name: "Spark" })).toBeVisible();
  });

  it("does not close on a modified click, which opens a tab and leaves this page", async () => {
    const { router, user, dialog } = await openedWithAnswer(true);
    await user.keyboard("{Control>}");
    await user.click(
      within(dialog).getByRole("link", { name: /Item I-0025/u }),
    );
    await user.keyboard("{/Control}");
    expect(screen.getByRole("dialog", { name: "Spark" })).toBeVisible();
    expect(router.state.location.pathname).toBe("/settings");
  });

  it("closes on a phone after a link, and the Spark button brings the conversation back", async () => {
    const { router, user, dialog } = await openedWithAnswer(true);
    expect(
      within(dialog).getByText(
        /Spark closes when you open a page or a record/u,
      ),
    ).toBeInTheDocument();
    await user.click(
      within(dialog).getByRole("link", { name: /Item I-0025/u }),
    );
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/master-data/items/I-0025");
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Spark" })).toBeNull();
    });
    // Focus goes to the page the link led to, not to the top of the document.
    expect(document.getElementById("main")).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Spark" }));
    const again = await screen.findByRole("dialog", { name: "Spark" });
    expect(thread(again).getByText(/holds item/u)).toBeVisible();
  });
});

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("not found");
  return value;
}

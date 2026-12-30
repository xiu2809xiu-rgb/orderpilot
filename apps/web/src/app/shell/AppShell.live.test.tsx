import type { SalesOrderDetail } from "@orderpilot/shared";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { draftDetail, NEW_ORDER_NO } from "@/features/orders/orderTestKit";
import { allFeatures } from "@/features/registry";
import i18n from "@/i18n";
import { json, sessionFor } from "@/test/fixtures";
import { lineAnswer, openLine } from "@/test/liveLine";
import { must } from "@/test/must";
import { renderApp } from "@/test/render";

// Two people and one draft order, through the whole shell: the form copies its
// record when it opens, so it is the page around it that must be drawn anew.

const NOTICE = "Something on this page has changed.";
const button = (name: string) => screen.getByRole("button", { name });
const quantity = () =>
  screen.findByRole("textbox", { name: "Quantity, line 1" });

function draftOf(pieces: string, version: number): SalesOrderDetail {
  const draft = draftDetail({ version });
  return {
    ...draft,
    lines: [{ ...must(draft.lines[0]), quantity: pieces }],
  };
}

/** Opens the draft with a live line. `colleagueSaves` changes it on the server, which then says so. */
async function openDraft() {
  let stored = draftOf("2.000", 3);
  const line = openLine();
  let lines = 0;
  const view = renderApp(`/orders/${NEW_ORDER_NO}`, {
    session: sessionFor("SUPPORT"),
    answer: (route) => {
      if (route === `GET /orders/${NEW_ORDER_NO}`) {
        return json(200, { data: stored });
      }
      if (route !== "GET /live") return undefined;
      lines += 1;
      return lineAnswer(line);
    },
  });
  expect(await quantity()).toHaveValue("2");
  await waitFor(() => {
    expect(lines).toBe(1);
  });
  return {
    ...view,
    colleagueSaves: async (pieces: string, version: number) => {
      stored = draftOf(pieces, version);
      line.tell("orders");
      await screen.findByText(NOTICE, { selector: "p:not(.sr-only)" });
    },
  };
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

describe("a form in the shell, when a colleague saves the same order", () => {
  it("keeps what is typed until the person asks, and then starts from what the colleague saved", async () => {
    const user = userEvent.setup();
    const { colleagueSaves } = await openDraft();
    const box = await quantity();
    await user.clear(box);
    await user.type(box, "5");

    await colleagueSaves("7.000", 4);
    expect(await quantity()).toHaveValue("5");
    // Right after the page, as the spoken words say. shell.css goes by it too,
    // to keep the last row and a focused control from hiding behind the notice.
    const notice = () => screen.getByRole("main").nextElementSibling;
    expect(notice()).toContainElement(screen.getByTestId("page-changed"));
    expect(notice()).toHaveAttribute("data-open", "saying");

    await user.click(button("Show the latest"));
    expect(notice()).toHaveAttribute("data-open", "asking");
    expect(await quantity()).toHaveValue("5");
    await user.click(button("Show it anyway"));
    expect(await quantity()).toHaveValue("7");
    expect(notice()).not.toHaveAttribute("data-open");
    // What was typed does not come back with the page.
    expect(screen.queryByText(/Draft restored/)).toBeNull();
    expect(
      Object.keys(localStorage).filter((key) => key.includes(".order.")),
    ).toEqual([]);
  });

  it("starts from it at once when nothing was typed", async () => {
    const user = userEvent.setup();
    const { colleagueSaves } = await openDraft();
    await colleagueSaves("7.000", 4);
    expect(await quantity()).toHaveValue("2");
    await user.click(button("Show the latest"));
    expect(await quantity()).toHaveValue("7");
  });
});

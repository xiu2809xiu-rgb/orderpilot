import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it } from "vitest";
import { axeViolations } from "@/test/axe";
import {
  draft,
  gate,
  loadPageWords,
  renderMessages,
  serveDrafts,
  type DraftsApi,
} from "./draftsTestKit";

beforeAll(async () => {
  await loadPageWords();
});

describe("discarding a message", () => {
  async function discarding(api: DraftsApi = {}) {
    api.drafts ??= [draft()];
    const requests = serveDrafts(api);
    const user = userEvent.setup();
    const { queries } = renderMessages();
    const card = await screen.findByRole("article");
    await user.click(within(card).getByRole("button", { name: "Discard" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Discard this message?",
    });
    return { api, requests, user, card, dialog, queries };
  }

  it("asks once, starts on Keep it, and gives focus back when the message is kept", async () => {
    const { dialog, user, card, requests } = await discarding();
    expect(
      within(dialog).getByRole("button", { name: "Keep it" }),
    ).toHaveFocus();
    expect(await axeViolations(document.body)).toEqual([]);
    await user.click(within(dialog).getByRole("button", { name: "Keep it" }));
    await waitFor(() => {
      expect(
        within(card).getByRole("button", { name: "Discard" }),
      ).toHaveFocus();
    });
    expect(requests.discarded).toEqual([]);
  });

  it("keeps the reason, folds the text and puts focus on the heading", async () => {
    const { dialog, user, card, requests } = await discarding();
    await user.type(
      within(dialog).getByLabelText("Reason (optional)"),
      "  Sent by phone  ",
    );
    await user.click(within(dialog).getByRole("button", { name: "Discard" }));
    expect(
      await within(card).findByText("Reason: Sent by phone"),
    ).toBeVisible();
    expect(requests.discarded).toEqual([
      { version: 3, reason: "Sent by phone" },
    ]);
    expect(within(card).queryByText(/being packed/)).toBeNull();
    expect(within(card).getByText(/Discarded by Sara Tan/)).toBeVisible();
    await waitFor(() => {
      expect(within(card).getByRole("heading")).toHaveFocus();
    });
    await user.click(
      within(card).getByRole("button", { name: "Show the message" }),
    );
    expect(within(card).getByText(/being packed/)).toBeVisible();
  });

  it("shows the ring on Discard until the message is folded", async () => {
    const { hold, open } = gate();
    const { dialog, user, card } = await discarding({ hold });
    const press = within(dialog).getByRole("button", { name: "Discard" });
    await user.click(press);
    expect(press).toHaveAttribute("data-progress", "working");
    expect(press).toHaveFocus();
    open();
    expect(
      await within(card).findByText(/Discarded by Sara Tan/),
    ).toBeVisible();
  });

  it("says a changed message was not discarded", async () => {
    const { dialog, user, card } = await discarding({
      fail: { discard: { status: 409, code: "CONFLICT" } },
    });
    await user.click(within(dialog).getByRole("button", { name: "Discard" }));
    expect(await within(card).findByRole("alert")).toHaveTextContent(
      "Someone changed this message, so it was not discarded.",
    );
  });

  it("discards the text the dialog was opened on, not one that arrived under it", async () => {
    const { dialog, user, api, queries, requests } = await discarding();
    api.drafts = [draft({ version: 9, subject: "Theirs" })];
    await queries.refetchQueries();
    await user.click(within(dialog).getByRole("button", { name: "Discard" }));
    await waitFor(() => {
      expect(requests.discarded).toHaveLength(1);
    });
    expect(requests.discarded).toEqual([{ version: 3 }]);
  });
});

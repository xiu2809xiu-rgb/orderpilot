import { onlineManager } from "@tanstack/react-query";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  draft,
  loadPageWords,
  renderMessages,
  serveDrafts,
  type DraftsApi,
} from "./draftsTestKit";

beforeAll(async () => {
  await loadPageWords();
});
afterEach(() => {
  onlineManager.setOnline(true);
});

/** One draft on screen, and then the browser loses its network. */
async function thenOffline(fail: NonNullable<DraftsApi["fail"]>) {
  const api: DraftsApi = { drafts: [draft()] };
  const requests = serveDrafts(api);
  const user = userEvent.setup();
  renderMessages();
  const card = await screen.findByRole("article");
  onlineManager.setOnline(false);
  api.fail = fail;
  return { api, requests, user, card };
}

const press = (
  user: ReturnType<typeof userEvent.setup>,
  within_: HTMLElement,
  name: string,
) => user.click(within(within_).getByRole("button", { name }));

describe("a press while the browser is offline", () => {
  it("fails a send at once, and reads nothing as read until it is", async () => {
    const { user, card, requests } = await thenOffline({
      send: "network",
      list: "network",
    });
    await press(user, card, "Send");
    await press(user, await screen.findByRole("dialog"), "Send");
    const alert = await within(card).findByRole("alert", {}, { timeout: 8000 });
    expect(alert).toHaveTextContent(
      "it is not known whether the message was sent",
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    await press(user, alert, "Load it again");
    await waitFor(
      () => {
        expect(within(card).getByRole("alert")).toHaveTextContent(
          "It could not be read just now.",
        );
      },
      { timeout: 10_000 },
    );
    expect(within(card).queryByRole("button", { name: "Send" })).toBeNull();
    expect(requests.sent).toHaveLength(1);
  }, 30_000);

  it("fails a save at once", async () => {
    const { user, card } = await thenOffline({ update: "network" });
    await press(user, card, "Edit");
    await user.type(screen.getByLabelText("Subject"), " mine");
    await press(user, card, "Save");
    expect(await within(card).findByRole("alert")).toHaveTextContent(
      "it is not known whether your change was saved",
    );
  });

  it("fails a discard at once", async () => {
    const { user, card } = await thenOffline({ discard: "network" });
    await press(user, card, "Discard");
    await press(user, await screen.findByRole("dialog"), "Discard");
    expect(
      await within(card).findByRole("alert", {}, { timeout: 8000 }),
    ).toHaveTextContent("it is not known whether the message was discarded");
  }, 20_000);

  it("fails a new message at once", async () => {
    const { user } = await thenOffline({ create: "network" });
    await user.click(screen.getByRole("button", { name: "New message" }));
    await press(user, await screen.findByRole("dialog"), "Write it myself");
    expect(
      await screen.findByText(
        /it is not known whether the message was started/,
        {},
        { timeout: 8000 },
      ),
    ).toBeVisible();
  }, 20_000);
});

import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ErrorCode } from "@orderpilot/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { axeViolations } from "@/test/axe";
import { holdBack } from "@/test/holdBack";
import {
  aiDraft,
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

const SUBJECT = "Update on your order PO-7731";

/** One draft, its send dialog open. */
async function asking(api: DraftsApi = {}) {
  api.drafts ??= [aiDraft()];
  const requests = serveDrafts(api);
  const user = userEvent.setup();
  renderMessages();
  const card = await screen.findByRole("article");
  await user.click(within(card).getByRole("button", { name: "Send" }));
  const dialog = await screen.findByRole("dialog", {
    name: "Send this message?",
  });
  const confirm = () =>
    user.click(within(dialog).getByRole("button", { name: "Send" }));
  return { api, requests, user, card, dialog, confirm };
}

describe("sending a message", () => {
  it("shows exactly what will leave, starts on Cancel, and has asked for nothing yet", async () => {
    const { dialog, requests } = await asking();
    expect(dialog).toHaveAccessibleDescription(
      "This exact text goes to the Mailpit test inbox. No customer receives it.",
    );
    expect(
      within(dialog).getByText("c-0001@customers.example.test"),
    ).toBeVisible();
    expect(within(dialog).getByText(SUBJECT)).toBeVisible();
    const region = within(dialog).getByRole("region", {
      name: "The message to be sent",
    });
    expect(region.textContent).toBe(
      "Hello,\n\nYour order is being packed.\n\nKind regards",
    );
    expect(
      within(dialog).getByRole("button", { name: "Cancel" }),
    ).toHaveFocus();
    expect(await axeViolations(document.body)).toEqual([]);
    expect(requests.sent).toEqual([]);
  });

  it("gives focus back to Send on Cancel, and sends nothing", async () => {
    const { card, dialog, user, requests } = await asking();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => {
      expect(within(card).getByRole("button", { name: "Send" })).toHaveFocus();
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(requests.sent).toEqual([]);
  });

  it("sends once however often it is pressed, then says who sent it", async () => {
    const { hold, open } = gate();
    const { card, dialog, user, requests } = await asking({ hold });
    const press = within(dialog).getByRole("button", { name: "Send" });
    await user.click(press);
    await user.click(press);
    await user.keyboard("{Escape}");
    expect(press).toHaveAttribute("aria-busy", "true");
    expect(press).toHaveFocus();
    open();
    expect(await within(card).findByText(/Sent by Sara Tan/)).toBeVisible();
    expect(requests.sent).toEqual([{ version: 3 }]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(within(card).getByText(/No customer received it/)).toBeVisible();
    expect(within(card).queryByRole("button")).toBeNull();
    expect(within(card).queryByText("Requires approval")).toBeNull();
    expect(
      await screen.findByText("Message sent to the test inbox"),
    ).toBeVisible();
    await waitFor(() => {
      expect(within(card).getByRole("heading")).toHaveFocus();
    });
  });

  it("keeps the question until the list has the sent message, so none is sent twice", async () => {
    const { card, dialog, confirm, requests } = await asking();
    const release = holdBack("*/api/v1/drafts");
    await confirm();
    await waitFor(() => {
      expect(requests.sent).toHaveLength(1);
    });
    // Longer than it takes to close when nothing is waited for.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(dialog).toBeInTheDocument();
    release();
    expect(await within(card).findByText(/Sent by Sara Tan/)).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  type Row = [string, ErrorCode, number, string, string[], string?];

  it.each<Row>([
    [
      "someone changed it",
      "CONFLICT",
      409,
      "Someone changed this message, so it was not sent.",
      ["Load it again"],
    ],
    [
      "the inbox failed",
      "UPSTREAM_UNAVAILABLE",
      503,
      "The test inbox did not take the message, so nothing was sent. Your message is kept.",
      ["Try again", "Edit", "Send", "Discard"],
    ],
    [
      "sending is off",
      "MAIL_DISABLED",
      503,
      "Sending is switched off here. Your message is kept.",
      ["Edit", "Send", "Discard"],
    ],
    [
      "bank details",
      "DRAFT_CONTENT_REFUSED",
      422,
      "This message holds what looks like bank details.",
      ["Edit", "Send", "Discard"],
    ],
    [
      "a real domain",
      "VALIDATION_FAILED",
      400,
      "The address in To is not on a test domain",
      ["Edit", "Send", "Discard"],
      "recipient",
    ],
    [
      "a note to the writer left in it",
      "VALIDATION_FAILED",
      400,
      "A note in brackets for you still stands in this message, so it was not sent. Edit it and put your own words there.",
      ["Edit", "Send", "Discard"],
      "body",
    ],
    [
      "too many sends",
      "RATE_LIMITED",
      429,
      "Wait a moment, then try again.",
      ["Try again", "Edit", "Send", "Discard"],
    ],
    [
      "access taken away",
      "FORBIDDEN",
      403,
      "You no longer have access to this.",
      [],
    ],
    [
      "the message gone",
      "NOT_FOUND",
      404,
      "This message is no longer there.",
      ["Load it again"],
    ],
    [
      "a server fault",
      "INTERNAL_ERROR",
      500,
      "it is not known whether the message was sent",
      ["Load it again"],
    ],
  ])("says what happened when %s", async (...row) => {
    const [, code, status, words, buttons, path] = row;
    const { card, confirm } = await asking({
      fail: {
        send: {
          status,
          code,
          ...(path ? { details: [{ path, message: "x" }] } : {}),
        },
      },
    });
    await confirm();
    const alert = await within(card).findByRole("alert");
    expect(alert).toHaveTextContent(words);
    expect(alert).toHaveTextContent("trace-drafts-1");
    expect(screen.queryByRole("dialog")).toBeNull();
    // The message stays with its refusal.
    expect(within(card).getByText(SUBJECT)).toBeVisible();
    const names = within(card)
      .queryAllByRole("button")
      .map((button) => button.textContent)
      .filter((text) => text !== "");
    expect(names).toEqual(buttons);
  });

  it.each<[string, string, string]>([
    [
      "SENT",
      "This message was already sent. It is shown as it is now.",
      "Sent",
    ],
    [
      "DISCARDED",
      "This message was discarded, so it was not sent.",
      "Discarded",
    ],
  ])(
    "shows a draft that turned %s meanwhile as it is now",
    async (status, words, badge) => {
      const { card, confirm, api } = await asking({
        fail: { send: { status: 409, code: "CONFLICT" } },
      });
      api.drafts = [draft({ status: status as "SENT" | "DISCARDED" })];
      await confirm();
      expect(await within(card).findByRole("alert")).toHaveTextContent(words);
      expect(within(card).getByText(badge)).toBeVisible();
      expect(within(card).queryByRole("button", { name: "Send" })).toBeNull();
    },
  );

  it("opens the same dialog again on Try again, rather than sending blind", async () => {
    const { card, confirm, user, requests } = await asking({
      fail: { send: { status: 503, code: "UPSTREAM_UNAVAILABLE" } },
    });
    await confirm();
    await user.click(
      await within(card).findByRole("button", { name: "Try again" }),
    );
    expect(
      await screen.findByRole("dialog", { name: "Send this message?" }),
    ).toBeVisible();
    expect(requests.sent).toHaveLength(1);
  });

  it("offers no second send when the connection drops, until the message is read again", async () => {
    const { card, confirm, user, requests, api } = await asking({
      fail: { send: "network" },
    });
    await confirm();
    const alert = await within(card).findByRole("alert");
    expect(alert).toHaveTextContent(
      "it is not known whether the message was sent",
    );
    expect(within(card).queryByRole("button", { name: "Send" })).toBeNull();
    expect(
      within(card).queryByRole("button", { name: "Try again" }),
    ).toBeNull();
    api.fail = { list: "network" };
    await user.click(
      within(alert).getByRole("button", { name: "Load it again" }),
    );
    await waitFor(
      () => {
        expect(within(card).getByRole("alert")).toHaveTextContent(
          "It could not be read just now.",
        );
      },
      { timeout: 10_000 },
    );
    expect(within(card).queryByRole("button", { name: "Send" })).toBeNull();
    api.fail = {};
    api.drafts = [
      aiDraft({
        status: "SENT",
        sentByName: "Sara Tan",
        sentAt: "2026-11-09T04:00:00.000Z",
      }),
    ];
    await user.click(
      within(card).getByRole("button", { name: "Load it again" }),
    );
    expect(await within(card).findByText(/Sent by Sara Tan/)).toBeVisible();
    expect(within(card).queryByRole("alert")).toBeNull();
    expect(requests.sent).toHaveLength(1);
  }, 30_000);

  it("still offers no send after the person looks at another tab and comes back", async () => {
    const { card, confirm, user } = await asking({ fail: { send: "network" } });
    await confirm();
    await within(card).findByRole("alert");
    await user.click(screen.getByRole("tab", { name: /^Lines/ }));
    await user.click(screen.getByRole("tab", { name: "Messages" }));
    const again = await screen.findByRole("article");
    expect(within(again).getByRole("alert")).toHaveTextContent(
      "it is not known whether the message was sent",
    );
    expect(within(again).queryByRole("button", { name: "Send" })).toBeNull();
    expect(
      within(again).getByRole("button", { name: "Load it again" }),
    ).toBeVisible();
  });

  it("does not say a sent message is shown as it is when it cannot be read", async () => {
    const { card, confirm, user, api } = await asking();
    api.drafts = [
      draft({
        status: "SENT",
        sentByName: "Dev Menon",
        sentAt: "2026-11-09T04:00:00.000Z",
      }),
    ];
    api.fail = {
      send: { status: 409, code: "CONFLICT" },
      list: { status: 404, code: "NOT_FOUND" },
    };
    await confirm();
    const alert = await within(card).findByRole("alert");
    expect(alert).toHaveTextContent(
      "This message was already sent, so nothing was changed. Load it again to see it as it is now.",
    );
    for (const name of ["Edit", "Send", "Discard"]) {
      expect(within(card).queryByRole("button", { name }), name).toBeNull();
    }
    api.fail = {};
    await user.click(
      within(alert).getByRole("button", { name: "Load it again" }),
    );
    expect(await within(card).findByText(/Sent by Dev Menon/)).toBeVisible();
  });
});

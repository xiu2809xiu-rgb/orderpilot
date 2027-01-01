import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ErrorCode } from "@orderpilot/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { axeViolations } from "@/test/axe";
import {
  draft,
  gate,
  loadPageWords,
  ORDER,
  renderMessages,
  serveDrafts,
  type DraftsApi,
} from "./draftsTestKit";

beforeAll(async () => {
  await loadPageWords();
});

type User = ReturnType<typeof userEvent.setup>;

async function choose(user: User, button: "Draft with AI" | "Write it myself") {
  await user.click(await screen.findByRole("button", { name: "New message" }));
  const dialog = await screen.findByRole("dialog", { name: "New message" });
  await user.click(within(dialog).getByRole("button", { name: button }));
}

describe("a new message", () => {
  it("asks what it is about, with a line of help each, and gives focus back on Escape", async () => {
    serveDrafts();
    const user = userEvent.setup();
    renderMessages();
    const opener = await screen.findByRole("button", { name: "New message" });
    await user.click(opener);
    const dialog = await screen.findByRole("dialog", { name: "New message" });
    const update = within(dialog).getByRole("radio", { name: "Order update" });
    expect(update).toBeChecked();
    expect(update).toHaveFocus();
    expect(dialog).toHaveAccessibleDescription("What is it about?");
    expect(within(dialog).getByRole("radiogroup")).toHaveAccessibleName(
      "What is it about?",
    );
    expect(update).toHaveAccessibleDescription(
      "The status and the expected ship date.",
    );
    await user.keyboard("{ArrowDown}");
    expect(
      within(dialog).getByRole("radio", { name: "Request for a revised PO" }),
    ).toHaveFocus();
    expect(await axeViolations(document.body)).toEqual([]);
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(opener).toHaveFocus();
    });
  });

  it("starts the kind that was chosen, and marks which one that is", async () => {
    const requests = serveDrafts();
    const user = userEvent.setup();
    renderMessages();
    await user.click(
      await screen.findByRole("button", { name: "New message" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "New message" });
    const update = within(dialog).getByRole("radio", { name: "Order update" });
    const revised = within(dialog).getByRole("radio", {
      name: "Request for a revised PO",
    });
    await user.click(revised);
    expect(revised).toBeChecked();
    expect(revised.querySelector(".lucide-circle-dot")).not.toBeNull();
    expect(update).not.toBeChecked();
    expect(update.querySelector(".lucide-circle-dot")).toBeNull();
    await user.click(
      within(dialog).getByRole("button", { name: "Draft with AI" }),
    );
    await screen.findByRole("article", { name: "Request for a revised PO" });
    expect(requests.created).toMatchObject([
      { kind: "CUSTOMER_REVISE_PO", mode: "ai" },
    ]);
  });

  it("says the AI is writing, then shows the draft with focus on its heading", async () => {
    const { hold, open } = gate();
    const requests = serveDrafts({ hold });
    const user = userEvent.setup();
    renderMessages();
    await choose(user, "Draft with AI");
    expect(
      await screen.findByText("The AI is writing a first version"),
    ).toHaveAttribute("role", "status");
    expect(screen.queryByRole("article")).toBeNull();
    // It does not also say that there is none, and to start one.
    expect(screen.queryByText(/No message has been written/)).toBeNull();
    open();
    const card = await screen.findByRole("article", { name: "Order update" });
    await waitFor(() => {
      expect(
        within(card).getByRole("heading", { name: "Order update" }),
      ).toHaveFocus();
    });
    expect(screen.queryByText("The AI is writing a first version")).toBeNull();
    expect(requests.created).toEqual([
      {
        kind: "CUSTOMER_ORDER_UPDATE",
        mode: "ai",
        subjectType: "ORDER",
        subjectNo: ORDER,
      },
    ]);
  });

  it("is still on its way when the person leaves the tab and comes back", async () => {
    const { hold, open } = gate();
    serveDrafts({ hold });
    const user = userEvent.setup();
    renderMessages();
    await choose(user, "Draft with AI");
    await screen.findByText("The AI is writing a first version");
    await user.click(screen.getByRole("tab", { name: /^Lines/ }));
    await user.click(screen.getByRole("tab", { name: "Messages" }));
    expect(
      await screen.findByText("The AI is writing a first version"),
    ).toBeVisible();
    open();
    expect(
      await screen.findByRole("article", { name: "Order update" }),
    ).toBeVisible();
  });

  it("opens the editor at once on a blank one", async () => {
    const requests = serveDrafts();
    const user = userEvent.setup();
    renderMessages();
    await choose(user, "Write it myself");
    const form = await screen.findByRole("form", {
      name: "Edit the message: Order update",
    });
    expect(within(form).getByLabelText("Subject")).toHaveValue("Made blank");
    expect(screen.getByRole("heading", { name: "Order update" })).toHaveFocus();
    expect(requests.created).toEqual([
      expect.objectContaining({ mode: "blank" }),
    ]);
  });

  it.each<[string, ErrorCode, number, string, string[]]>([
    [
      "five open drafts",
      "CONFLICT",
      409,
      "Five messages are already open for this order. Send or discard one of them first.",
      ["Dismiss"],
    ],
    [
      "the data policy",
      "FORBIDDEN",
      403,
      "The AI may not write this message",
      ["Write it myself", "Dismiss"],
    ],
    [
      "a refused text",
      "DRAFT_CONTENT_REFUSED",
      422,
      "it held a bank detail, a link or an amount",
      ["Try again", "Write it myself", "Dismiss"],
    ],
    [
      "the daily limit",
      "RATE_LIMITED",
      429,
      "today's limit of AI calls is reached",
      ["Try again", "Write it myself", "Dismiss"],
    ],
    [
      "a failed provider",
      "UPSTREAM_UNAVAILABLE",
      503,
      "The AI did not answer with a text that could be used.",
      ["Try again", "Write it myself", "Dismiss"],
    ],
    [
      "a server fault",
      "INTERNAL_ERROR",
      500,
      "The message could not be started.",
      ["Try again", "Write it myself", "Dismiss"],
    ],
  ])(
    "says why when the AI cannot: %s",
    async (_, code, status, words, buttons) => {
      serveDrafts({ fail: { create: { status, code } } });
      const user = userEvent.setup();
      renderMessages();
      await choose(user, "Draft with AI");
      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(words);
      expect(alert).toHaveTextContent("trace-drafts-1");
      expect(
        within(alert)
          .getAllByRole("button")
          .map((button) => button.textContent)
          .filter((text) => text !== ""),
      ).toEqual(buttons);
    },
  );

  it("says it is not known whether it was started when no answer comes", async () => {
    const requests = serveDrafts({ fail: { create: "network" } });
    const user = userEvent.setup();
    renderMessages();
    await choose(user, "Draft with AI");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "it is not known whether the message was started",
    );
    // The list is read again, since the message may be stored.
    await waitFor(() => {
      expect(requests.lists.length).toBeGreaterThan(1);
    });
  });

  it("tries again, writes it by hand, or is dismissed", async () => {
    const api: DraftsApi = {
      fail: { create: { status: 503, code: "UPSTREAM_UNAVAILABLE" } },
    };
    const requests = serveDrafts(api);
    const user = userEvent.setup();
    renderMessages();
    const press = async (name: string) => {
      const alert = await screen.findByRole("alert");
      await user.click(within(alert).getByRole("button", { name }));
    };
    await choose(user, "Draft with AI");
    await press("Try again");
    await waitFor(() => {
      expect(requests.created).toHaveLength(2);
    });
    await press("Dismiss");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(
      screen.getByRole("heading", { name: "Messages to the customer" }),
    ).toHaveFocus();
    await choose(user, "Draft with AI");
    await screen.findByRole("alert");
    api.fail = {};
    await press("Write it myself");
    expect(await screen.findByRole("form")).toBeVisible();
    expect(requests.created.at(-1)).toMatchObject({ mode: "blank" });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("does not take focus from a person who is typing when the draft arrives", async () => {
    const api: DraftsApi = { drafts: [draft()] };
    const { hold, open } = gate();
    serveDrafts(api);
    const user = userEvent.setup();
    renderMessages();
    await screen.findByRole("article");
    api.hold = hold;
    await choose(user, "Draft with AI");
    await user.click(screen.getByRole("button", { name: "Edit" }));
    const subject = screen.getByLabelText("Subject");
    await user.click(subject);
    open();
    await waitFor(() => {
      expect(screen.getAllByRole("article")).toHaveLength(2);
    });
    await new Promise((done) => setTimeout(done, 50));
    expect(subject).toHaveFocus();
  });
});

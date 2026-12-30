import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it } from "vitest";
import { axeViolations } from "@/test/axe";
import { watchProgress } from "@/test/watchProgress";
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

/** One draft, its editor open. */
async function editing(api: DraftsApi = {}) {
  api.drafts ??= [draft()];
  const requests = serveDrafts(api);
  const user = userEvent.setup();
  const view = renderMessages();
  const card = await screen.findByRole("article");
  await user.click(within(card).getByRole("button", { name: "Edit" }));
  return {
    ...view,
    api,
    requests,
    user,
    card,
    subject: () => screen.getByLabelText("Subject"),
    message: () => screen.getByLabelText("Message"),
    save: () => user.click(screen.getByRole("button", { name: "Save" })),
  };
}

describe("editing a message", () => {
  it("is a form with the counts, with Send and Discard out of reach until it closes", async () => {
    const { card, user, subject } = await editing();
    expect(subject()).toHaveValue("Update on your order PO-7731");
    expect(within(card).getByText("28 of 150 characters")).toBeVisible();
    expect(within(card).queryByRole("button", { name: "Send" })).toBeNull();
    expect(within(card).queryByRole("button", { name: "Discard" })).toBeNull();
    await user.type(subject(), "!");
    expect(within(card).getByText("29 of 150 characters")).toBeVisible();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("saves only what changed, with the version the person saw, and gives focus back to Edit", async () => {
    const { card, user, subject, save, requests } = await editing();
    await user.clear(subject());
    await user.type(subject(), "A new subject");
    await save();
    expect(await within(card).findByText("A new subject")).toBeVisible();
    expect(requests.updated).toEqual([
      { version: 3, subject: "A new subject" },
    ]);
    await waitFor(() => {
      expect(within(card).getByRole("button", { name: "Edit" })).toHaveFocus();
    });
    expect(await screen.findByText("Message saved")).toBeVisible();
  });

  it("just closes when nothing changed, and Cancel drops what was typed", async () => {
    const { card, user, subject, save, requests } = await editing();
    await save();
    await waitFor(() => {
      expect(screen.queryByRole("form")).toBeNull();
    });
    await user.click(within(card).getByRole("button", { name: "Edit" }));
    await user.type(subject(), " typed and dropped");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("form")).toBeNull();
    await waitFor(() => {
      expect(within(card).getByRole("button", { name: "Edit" })).toHaveFocus();
    });
    expect(
      within(card).getByText("Update on your order PO-7731"),
    ).toBeVisible();
    expect(requests.updated).toEqual([]);
  });

  it("refuses an empty field in words, and asks the server for nothing", async () => {
    const { user, subject, save, requests } = await editing();
    await user.clear(subject());
    await save();
    expect(await screen.findByText("Fill this in.")).toBeVisible();
    expect(subject()).toHaveAttribute("aria-invalid", "true");
    expect(requests.updated).toEqual([]);
  });

  it("puts a refused recipient on To, in the server's words", async () => {
    const { user, save } = await editing({
      fail: {
        update: {
          status: 400,
          code: "VALIDATION_FAILED",
          details: [{ path: "recipient", message: "Only test domains." }],
        },
      },
    });
    const to = screen.getByLabelText("To");
    await user.clear(to);
    await user.type(to, "someone@gmail.com");
    await save();
    expect(await screen.findByText("Only test domains.")).toBeVisible();
    expect(to).toHaveAttribute("aria-invalid", "true");
    expect(to).toHaveFocus();
  });

  it("puts refused bank details on Message", async () => {
    const { user, message, save } = await editing({
      fail: { update: { status: 422, code: "DRAFT_CONTENT_REFUSED" } },
    });
    await user.type(message(), " IBAN");
    await save();
    expect(
      await screen.findByText(
        "Take out the bank details. They travel only on the proforma invoice.",
      ),
    ).toBeVisible();
    expect(message()).toHaveAttribute("aria-invalid", "true");
  });

  it("keeps the typed text when someone else changed the message, until it is loaded again", async () => {
    const { card, user, subject, save, api } = await editing({
      fail: { update: { status: 409, code: "CONFLICT" } },
    });
    await user.type(subject(), " mine");
    api.drafts = [draft({ version: 4, subject: "Theirs" })];
    await save();
    const alert = await within(card).findByRole("alert");
    expect(alert).toHaveTextContent("Someone changed this message");
    expect(alert).toHaveTextContent("what you typed is lost");
    expect(subject()).toHaveValue("Update on your order PO-7731 mine");
    await user.click(
      within(alert).getByRole("button", { name: "Load it again" }),
    );
    expect(await within(card).findByText("Theirs")).toBeVisible();
    expect(screen.queryByRole("form")).toBeNull();
    await waitFor(() => {
      expect(within(card).getByRole("heading")).toHaveFocus();
    });
  });

  it("saves with the version that was on screen when Edit was pressed, not a newer one", async () => {
    const { user, subject, save, requests, api, queries } = await editing();
    await user.type(subject(), " mine");
    api.drafts = [draft({ version: 9 })];
    await queries.refetchQueries();
    await save();
    await waitFor(() => {
      expect(requests.updated).toHaveLength(1);
    });
    expect(requests.updated[0]).toMatchObject({ version: 3 });
  });

  it.each([
    ["sent", "SENT", "This message was already sent", /Sent by Dev Menon/],
    ["discarded", "DISCARDED", "This message was discarded", /Discarded by/],
  ] as const)(
    "keeps the typed text when someone else %s the message, until it is loaded again",
    async (_word, status, words, history) => {
      const { card, user, subject, save, api } = await editing({
        fail: { update: { status: 409, code: "CONFLICT" } },
      });
      await user.type(subject(), " mine");
      api.drafts = [
        draft({
          status,
          ...(status === "SENT"
            ? { sentByName: "Dev Menon", sentAt: "2026-11-09T04:00:00.000Z" }
            : {
                discardedByName: "Dev Menon",
                discardedAt: "2026-11-09T04:00:00.000Z",
              }),
        }),
      ];
      await save();
      const alert = await within(card).findByRole("alert");
      expect(alert).toHaveTextContent(`${words}, so nothing was changed.`);
      expect(alert).toHaveTextContent("what you typed is lost");
      expect(subject()).toHaveValue("Update on your order PO-7731 mine");
      await user.click(
        within(alert).getByRole("button", { name: "Load it again" }),
      );
      expect(await within(card).findByText(history)).toBeVisible();
      expect(screen.queryByRole("form")).toBeNull();
      expect(within(card).queryByRole("alert")).toBeNull();
    },
  );

  it("keeps the typed text and offers to load it when no answer comes", async () => {
    const { card, user, subject, save } = await editing({
      fail: { update: "network" },
    });
    await user.type(subject(), " mine");
    await save();
    const alert = await within(card).findByRole("alert");
    expect(alert).toHaveTextContent(
      "it is not known whether your change was saved",
    );
    expect(subject()).toHaveValue("Update on your order PO-7731 mine");
    expect(
      within(alert).getByRole("button", { name: "Load it again" }),
    ).toBeVisible();
  });

  it("asks before a change of tab drops unsaved text, and keeps it for a person who stays", async () => {
    const { user, subject, router } = await editing();
    await user.type(subject(), " unsaved");
    await user.click(screen.getByRole("tab", { name: /^Lines/ }));
    const ask = await screen.findByRole("dialog", {
      name: "Leave without saving?",
    });
    await user.click(within(ask).getByRole("button", { name: "Keep editing" }));
    expect(subject()).toHaveValue("Update on your order PO-7731 unsaved");
    expect(router.state.location.search).toBe("?tab=messages");
    // Back in the field, so the pressed tab does not take focus and ask again.
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(subject()).toHaveFocus();
    await user.click(screen.getByRole("tab", { name: /^Lines/ }));
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: /Leave/,
      }),
    );
    await waitFor(() => {
      expect(router.state.location.search).toBe("?tab=lines");
    });
  });

  it("asks nothing when nothing was typed", async () => {
    const { user, router } = await editing();
    await user.click(screen.getByRole("tab", { name: /^Lines/ }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(router.state.location.search).toBe("?tab=lines");
  });

  it("shows the ring on Save and stays open on Cancel while a save is on its way", async () => {
    const { hold, open } = gate();
    const { user, subject, save, requests } = await editing({ hold });
    await user.type(subject(), " mine");
    const seen = watchProgress(screen.getByRole("button", { name: "Save" }));
    await save();
    const cancel = screen.getByRole("button", { name: "Cancel" });
    await user.click(cancel);
    expect(subject()).toHaveValue("Update on your order PO-7731 mine");
    expect(cancel).toHaveAttribute("aria-disabled", "true");
    expect(seen).toEqual(["at rest", "working"]);
    open();
    expect(await screen.findByText("Message saved")).toBeVisible();
    expect(requests.updated).toHaveLength(1);
  });

  it.each([
    ["Cancel", ""],
    ["Save with nothing changed", " mine"],
  ])(
    "reads a message left unknown before it offers anything, after %s",
    async (press, undo) => {
      const { card, user, subject, save, api } = await editing({
        fail: { update: "network" },
      });
      await user.type(subject(), " mine");
      await save();
      await within(card).findByRole("alert");
      api.fail = { list: { status: 404, code: "NOT_FOUND" } };
      if (undo === "") {
        await user.click(screen.getByRole("button", { name: "Cancel" }));
      } else {
        await user.type(subject(), "{Backspace>5/}");
        await save();
      }
      expect(screen.queryByRole("form")).toBeNull();
      await waitFor(() => {
        expect(within(card).getByRole("alert")).toHaveTextContent(
          "It could not be read just now.",
        );
      });
      expect(within(card).getByRole("alert")).toHaveTextContent(
        "It is not known whether your change was saved. Load it again to see what is stored.",
      );
      for (const name of ["Edit", "Send", "Discard"]) {
        expect(within(card).queryByRole("button", { name }), name).toBeNull();
      }
      expect(within(card).getByRole("heading")).toHaveFocus();
      api.fail = {};
      await user.click(
        within(card).getByRole("button", { name: "Load it again" }),
      );
      expect(
        await within(card).findByRole("button", { name: "Edit" }),
      ).toBeVisible();
      expect(within(card).queryByRole("alert")).toBeNull();
    },
  );

  it("shows the newer text on Cancel after someone else changed the message", async () => {
    const { card, user, subject, save, api } = await editing({
      fail: { update: { status: 409, code: "CONFLICT" } },
    });
    await user.type(subject(), " mine");
    api.drafts = [draft({ version: 4, subject: "Theirs" })];
    await save();
    await within(card).findByRole("alert");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await within(card).findByText("Theirs")).toBeVisible();
    expect(within(card).queryByRole("alert")).toBeNull();
  });

  it("gives no buttons back on Cancel once a save was refused for want of access", async () => {
    const { card, user, subject, save } = await editing({
      fail: { update: { status: 403, code: "FORBIDDEN" } },
    });
    await user.type(subject(), " mine");
    await save();
    await within(card).findByRole("alert");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("form")).toBeNull();
    expect(within(card).getByRole("alert")).toHaveTextContent(
      "You no longer have access to this",
    );
    expect(within(card).queryByRole("button", { name: "Send" })).toBeNull();
  });

  it("keeps the typed text when the message was sent but cannot be read yet", async () => {
    const { card, user, subject, save, api } = await editing({
      fail: { update: { status: 409, code: "CONFLICT" } },
    });
    await user.type(subject(), " mine");
    api.drafts = [
      draft({
        status: "SENT",
        sentByName: "Dev Menon",
        sentAt: "2026-11-09T04:00:00.000Z",
      }),
    ];
    api.fail = {
      update: { status: 409, code: "CONFLICT" },
      list: { status: 404, code: "NOT_FOUND" },
    };
    await save();
    const alert = await within(card).findByRole("alert");
    expect(alert).toHaveTextContent(
      "This message was already sent, so nothing was changed.",
    );
    const load = () =>
      user.click(within(card).getByRole("button", { name: "Load it again" }));
    await load();
    await waitFor(() => {
      expect(within(card).getByRole("alert")).toHaveTextContent(
        "It could not be read just now.",
      );
    });
    expect(subject()).toHaveValue("Update on your order PO-7731 mine");
    api.fail = {};
    await load();
    expect(await within(card).findByText(/Sent by Dev Menon/)).toBeVisible();
    expect(screen.queryByRole("form")).toBeNull();
  });

  it("puts focus on the tab the person left for", async () => {
    const { user, subject } = await editing();
    await user.type(subject(), " unsaved");
    await user.click(screen.getByRole("tab", { name: /^Lines/ }));
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: /Leave/,
      }),
    );
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: /^Lines/ })).toHaveFocus();
    });
  });
});

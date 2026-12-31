import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { useToastStore } from "@/components/common/toast";
import { readDone } from "@/features/directions/screens/home/doneToday";
import { useSessionStore } from "@/stores/session";
import { axeViolations } from "@/test/axe";
import { holdBack } from "@/test/holdBack";
import {
  draft,
  gate,
  loadPageWords,
  ORDER,
  renderMessages,
  requestTask,
  serveDrafts,
  submittedDetail,
  type DraftsApi,
} from "./draftsTestKit";

/**
 * The request for a revised PO (#228): how a person gets to it, that there is
 * one at a time, and that sending it finishes their task.
 */
beforeAll(async () => {
  await loadPageWords();
});

beforeEach(() => {
  localStorage.clear();
  useToastStore.setState({ items: [] });
});

/** Longer than anything takes that does not wait for what is held back. */
const pause = () => new Promise((resolve) => setTimeout(resolve, 50));

const ASK = "?tab=messages&ask=revised-po";
const TITLE = "Ask for a revised PO";

const short = () =>
  submittedDetail({
    shortage: {
      itemNo: "I-0001",
      ordered: "5",
      availableStock: "2",
      shortBy: "3",
    },
    shortageCount: 1,
  });
const request = (over: Parameters<typeof draft>[0] = {}) =>
  draft({
    kind: "CUSTOMER_REVISE_PO",
    subject: "Your order PO-7731: a revised PO, please",
    ...over,
  });
const panelHeading = () =>
  screen.getByRole("heading", { name: "Messages to the customer" });

describe("a link that asks for a revised PO", () => {
  it("opens the one question that is left, and asks it once", async () => {
    const requests = serveDrafts();
    const { router } = renderMessages({ search: ASK });
    const dialog = await screen.findByRole("dialog", { name: TITLE });
    expect(dialog).toHaveAccessibleDescription(
      "Who writes the first version? You read it before you send it.",
    );
    // What it is about is known, so that is not asked.
    expect(within(dialog).queryByRole("radio")).toBeNull();
    expect(
      within(dialog).getByRole("button", { name: "Draft with AI" }),
    ).toHaveFocus();
    // A reload or Back does not ask again.
    await waitFor(() => {
      expect(router.state.location.search).toBe("?tab=messages");
    });
    expect(await axeViolations(document.body)).toEqual([]);
    // Following the link stored nothing.
    expect(requests.created).toEqual([]);
  });

  it("leaves the person at the messages when they close the question", async () => {
    serveDrafts();
    const user = userEvent.setup();
    renderMessages({ search: ASK });
    await screen.findByRole("dialog", { name: TITLE });
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(panelHeading()).toHaveFocus();
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("is answered in its place, so Back does not come past it again", async () => {
    serveDrafts();
    const user = userEvent.setup();
    const { router } = renderMessages();
    await screen.findByText(/No message has been written/);
    const { key } = router.state.location;
    await router.navigate(`/orders/${ORDER}${ASK}`);
    await screen.findByRole("dialog", { name: TITLE });
    await user.keyboard("{Escape}");
    await router.navigate(-1);
    await waitFor(() => {
      expect(router.state.location.key).toBe(key);
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each([
    ["Draft with AI", "ai"],
    ["Write it myself", "blank"],
  ] as const)("starts the request on %s", async (button, mode) => {
    const requests = serveDrafts();
    const user = userEvent.setup();
    renderMessages({ search: ASK });
    const dialog = await screen.findByRole("dialog", { name: TITLE });
    await user.click(within(dialog).getByRole("button", { name: button }));
    await screen.findByRole("article", { name: "Request for a revised PO" });
    expect(requests.created).toEqual([
      {
        kind: "CUSTOMER_REVISE_PO",
        mode,
        subjectType: "ORDER",
        subjectNo: ORDER,
      },
    ]);
  });

  it("waits for the messages, then shows a request that is still open instead of a second one", async () => {
    serveDrafts({ drafts: [draft(), request({ id: "r-open" })] });
    const { router } = renderMessages({ search: ASK });
    const card = await screen.findByRole("article", {
      name: "Request for a revised PO",
    });
    await waitFor(() => {
      expect(within(card).getByRole("heading")).toHaveFocus();
    });
    expect(router.state.location.search).toBe("?tab=messages");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("asks although an earlier request was sent or discarded", async () => {
    serveDrafts({
      drafts: [
        request({ id: "r-sent", status: "SENT" }),
        request({ id: "r-gone", status: "DISCARDED" }),
      ],
    });
    renderMessages({ search: ASK });
    expect(
      await screen.findByRole("dialog", { name: TITLE }),
    ).toBeInTheDocument();
  });

  it("starts no second one while the first is being written", async () => {
    const { hold, open } = gate();
    const requests = serveDrafts({ hold });
    const user = userEvent.setup();
    const { router } = renderMessages({ search: ASK });
    const dialog = await screen.findByRole("dialog", { name: TITLE });
    await user.click(
      within(dialog).getByRole("button", { name: "Draft with AI" }),
    );
    await screen.findByText("The AI is writing a first version");
    await router.navigate(`/orders/${ORDER}${ASK}`);
    await waitFor(() => {
      expect(router.state.location.search).toBe("?tab=messages");
    });
    expect(panelHeading()).toHaveFocus();
    expect(screen.queryByRole("dialog")).toBeNull();
    open();
    await screen.findByRole("article", { name: "Request for a revised PO" });
    expect(requests.created).toHaveLength(1);
  });

  it("asks while a message about something else is being written", async () => {
    const { hold, open } = gate();
    serveDrafts({ hold });
    const user = userEvent.setup();
    const { router } = renderMessages();
    await user.click(
      await screen.findByRole("button", { name: "New message" }),
    );
    await user.click(
      await screen.findByRole("button", { name: "Draft with AI" }),
    );
    await screen.findByText("The AI is writing a first version");
    await router.navigate(`/orders/${ORDER}${ASK}`);
    expect(
      await screen.findByRole("dialog", { name: TITLE }),
    ).toBeInTheDocument();
    open();
  });

  it("asks again when the request before it could not be started", async () => {
    serveDrafts({
      fail: { create: { status: 503, code: "UPSTREAM_UNAVAILABLE" } },
    });
    const user = userEvent.setup();
    const { router } = renderMessages({ search: ASK });
    await user.click(
      await screen.findByRole("button", { name: "Draft with AI" }),
    );
    await screen.findByRole("alert");
    await router.navigate(`/orders/${ORDER}${ASK}`);
    expect(
      await screen.findByRole("dialog", { name: TITLE }),
    ).toBeInTheDocument();
  });

  it("still asks when the messages could not be read", async () => {
    serveDrafts({ fail: { list: { status: 404, code: "NOT_FOUND" } } });
    renderMessages({ search: ASK });
    expect(
      await screen.findByRole("dialog", { name: TITLE }),
    ).toBeInTheDocument();
  });

  it("asks nothing of a person who may only read the messages", async () => {
    serveDrafts();
    const { router } = renderMessages({
      search: ASK,
      permissions: ["drafts.read", "orders.read"],
    });
    await screen.findByText(/No message has been written/);
    await waitFor(() => {
      expect(router.state.location.search).toBe("?tab=messages");
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("leaves another word in the address alone", async () => {
    serveDrafts();
    const { router } = renderMessages({ search: "?tab=messages&ask=other" });
    await screen.findByText(/No message has been written/);
    expect(router.state.location.search).toBe("?tab=messages&ask=other");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("the note on a short order", () => {
  const NOTE = "The order asks for more than is in stock.";
  /** A sample, whose own sentence says that the order has been read. */
  const shortSample = () => ({ ...short(), captureState: null });

  it("waits until the messages say that none was made", async () => {
    serveDrafts({ detail: shortSample() });
    const release = holdBack("*/api/v1/drafts");
    renderMessages();
    await screen.findByText(/This is a sample order/);
    expect(screen.queryByText(NOTE)).toBeNull();
    release();
    expect(await screen.findByText(NOTE)).toBeVisible();
  });

  it("is not for a person who may only read the messages", async () => {
    serveDrafts({ detail: shortSample() });
    renderMessages({ permissions: ["drafts.read", "orders.read"] });
    await screen.findByText(/This is a sample order/);
    await screen.findByText(/No message has been written/);
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it("offers the request, and gives the focus back to its button", async () => {
    serveDrafts({ detail: short() });
    const user = userEvent.setup();
    renderMessages();
    expect(await screen.findByText(NOTE)).toBeVisible();
    const button = screen.getByRole("button", { name: TITLE });
    await user.click(button);
    const dialog = await screen.findByRole("dialog", { name: TITLE });
    expect(within(dialog).queryByRole("radio")).toBeNull();
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(button).toHaveFocus();
    });
  });

  it.each([
    ["is open", "DRAFT"],
    ["was sent", "SENT"],
  ] as const)("goes once a request %s", async (_, status) => {
    serveDrafts({ detail: short(), drafts: [request({ status })] });
    renderMessages();
    await screen.findByRole("article");
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it("is back when the only request was discarded", async () => {
    serveDrafts({
      detail: short(),
      drafts: [request({ status: "DISCARDED" })],
    });
    renderMessages();
    await screen.findByRole("article");
    expect(screen.getByText(NOTE)).toBeVisible();
  });

  it("stands back while the person's own task offers the same at the top of the page", async () => {
    serveDrafts({ detail: short(), tasks: [requestTask()] });
    renderMessages();
    await screen.findByText(/No message has been written/);
    await waitFor(() => {
      expect(screen.queryByText(NOTE)).toBeNull();
    });
  });
});

describe("sending the request while it is the person's task", () => {
  const HINT =
    "Your task to ask for a revised PO is still open. If this message did it, press Mark as asked at the top of this page.";
  const LINE =
    "This exact text goes to the Mailpit test inbox. No customer receives it.";

  async function sending(api: DraftsApi) {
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
    return { requests, card, dialog, confirm };
  }
  const toasts = () =>
    useToastStore.getState().items.map(({ message, description, undo }) => ({
      message,
      description,
      undo: undo !== undefined,
    }));

  it("says so beforehand, finishes the task with the send, and notes it in Done today", async () => {
    const { requests, card, dialog, confirm } = await sending({
      drafts: [request()],
      tasks: [requestTask()],
    });
    await waitFor(() => {
      expect(dialog).toHaveAccessibleDescription(
        `${LINE} Sending it also finishes your task.`,
      );
    });
    // Nothing has left yet, so there is nothing to mark as asked.
    expect(within(card).queryByText(HINT)).toBeNull();
    expect(requests.completed).toEqual([]);
    await confirm();
    expect(await within(card).findByText(/Sent by Sara Tan/)).toBeVisible();
    expect(requests.sent).toHaveLength(1);
    expect(requests.completed).toEqual([requestTask().id]);
    expect(toasts()).toEqual([
      {
        message: "Message sent to the test inbox",
        description:
          "Your task is done too. The order stays on hold until the customer sends a revised PO.",
        // A message that has left cannot be taken back, so neither can its task.
        undo: false,
      },
    ]);
    const viewer = useSessionStore.getState().session?.user.id ?? null;
    expect(readDone(viewer)).toMatchObject([
      { kind: "REQUEST_PO_REVISION", orderNo: ORDER },
    ]);
    expect(within(card).queryByText(HINT)).toBeNull();
  });

  it("says that both are done once the page shows it", async () => {
    const { requests, confirm } = await sending({
      drafts: [request()],
      tasks: [requestTask()],
    });
    const release = holdBack("*/api/v1/drafts");
    await confirm();
    await waitFor(() => {
      expect(requests.completed).toHaveLength(1);
    });
    await pause();
    expect(toasts()).toEqual([]);
    release();
    await waitFor(() => {
      expect(toasts()).toHaveLength(1);
    });
  });

  it("counts as sent although the task could not be finished, and says how to finish it", async () => {
    const { requests, card, confirm } = await sending({
      drafts: [request()],
      tasks: [requestTask()],
      fail: { complete: { status: 500, code: "INTERNAL_ERROR" } },
    });
    await confirm();
    expect(await within(card).findByText(/Sent by Sara Tan/)).toBeVisible();
    expect(await within(card).findByText(HINT)).toBeVisible();
    expect(within(card).queryByRole("alert")).toBeNull();
    expect(requests.completed).toHaveLength(1);
    expect(toasts()).toEqual([
      {
        message: "Message sent to the test inbox",
        description: undefined,
        undo: false,
      },
    ]);
    const viewer = useSessionStore.getState().session?.user.id ?? null;
    expect(readDone(viewer)).toEqual([]);
  });

  it("finishes nothing when the message did not leave", async () => {
    const { requests, card, confirm } = await sending({
      drafts: [request()],
      tasks: [requestTask()],
      fail: { send: { status: 503, code: "UPSTREAM_UNAVAILABLE" } },
    });
    await confirm();
    expect(await within(card).findByRole("alert")).toHaveTextContent(
      "nothing was sent",
    );
    expect(requests.completed).toEqual([]);
    expect(toasts()).toEqual([]);
  });

  it("finishes nothing with an order update", async () => {
    const { requests, card, dialog, confirm } = await sending({
      drafts: [draft()],
      tasks: [requestTask()],
    });
    expect(dialog).toHaveAccessibleDescription(LINE);
    await confirm();
    expect(await within(card).findByText(/Sent by Sara Tan/)).toBeVisible();
    expect(requests.completed).toEqual([]);
    expect(within(card).queryByText(HINT)).toBeNull();
  });

  it("finishes nothing when the person has no such task", async () => {
    const { requests, card, dialog, confirm } = await sending({
      drafts: [request()],
      tasks: [{ ...requestTask(), kind: "SEND_PI" }],
    });
    expect(dialog).toHaveAccessibleDescription(LINE);
    await confirm();
    expect(await within(card).findByText(/Sent by Sara Tan/)).toBeVisible();
    expect(requests.completed).toEqual([]);
  });

  it("points to Mark as asked under a request that was sent before the task came", async () => {
    serveDrafts({
      drafts: [request({ status: "SENT" })],
      tasks: [requestTask()],
    });
    renderMessages();
    expect(await screen.findByText(HINT)).toBeVisible();
  });
});

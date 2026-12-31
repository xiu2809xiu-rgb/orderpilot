import type { QueryClient } from "@tanstack/react-query";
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
/** What our rules would write today of the item that is short. */
const NOW = "USB hub (I-0001): you ordered 5, we can supply 3";
/** When every answer the page waits for is here, nothing changes any more. */
const settled = (queries: QueryClient) =>
  waitFor(() => {
    expect(queries.isFetching()).toBe(0);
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

  it("asks when the quantities of the open request are not today's", async () => {
    serveDrafts({ drafts: [request({ quantitiesNow: [NOW] })] });
    renderMessages({ search: ASK });
    expect(
      await screen.findByRole("dialog", { name: TITLE }),
    ).toBeInTheDocument();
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

  it("says that one is already open when somebody else has just started it", async () => {
    const api: DraftsApi = {
      fail: {
        create: {
          status: 409,
          code: "CONFLICT",
          details: [{ path: "kind", message: "request_open" }],
        },
      },
    };
    serveDrafts(api);
    const user = userEvent.setup();
    renderMessages({ search: ASK });
    const write = await screen.findByRole("button", { name: "Draft with AI" });
    api.drafts = [request()];
    await user.click(write);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "A request for a revised PO is already open for this order. Send it, or discard it first.",
    );
    // Trying again would bring the same answer, whoever writes it.
    expect(
      within(alert).queryByRole("button", { name: "Try again" }),
    ).toBeNull();
    expect(
      within(alert).queryByRole("button", { name: "Write it myself" }),
    ).toBeNull();
    // It is there to be read and sent.
    expect(
      await screen.findByRole("article", { name: "Request for a revised PO" }),
    ).toBeVisible();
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
    const { queries } = renderMessages();
    await screen.findByRole("article");
    await settled(queries);
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it.each([
    ["is open", "DRAFT"],
    ["was sent", "SENT"],
  ] as const)(
    "is back when the request that %s has quantities that are not today's",
    async (_, status) => {
      serveDrafts({
        detail: short(),
        drafts: [request({ status, quantitiesNow: [NOW] })],
      });
      renderMessages();
      expect(await screen.findByText(NOTE)).toBeVisible();
    },
  );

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
    serveDrafts({ detail: shortSample(), tasks: [requestTask()] });
    const { queries } = renderMessages();
    await screen.findByText(/This is a sample order/);
    await screen.findByText(/No message has been written/);
    await settled(queries);
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it("waits until it is known whether the person has that task", async () => {
    serveDrafts({ detail: shortSample() });
    const release = holdBack("*/api/v1/workflows/tasks");
    renderMessages();
    await screen.findByText(/This is a sample order/);
    await screen.findByText(/No message has been written/);
    expect(screen.queryByText(NOTE)).toBeNull();
    release();
    expect(await screen.findByText(NOTE)).toBeVisible();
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
          "Your task is done too. The order stays on hold until a revised PO comes or the order is cancelled.",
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

  it("waits for the messages alone, and not for the rest of the page", async () => {
    const { requests, card, confirm } = await sending({
      drafts: [request()],
      tasks: [requestTask()],
    });
    const release = holdBack("*/api/v1/orders/:orderNo");
    const before = requests.lists.length;
    await confirm();
    expect(await within(card).findByText(/Sent by Sara Tan/)).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(toasts()).toHaveLength(1);
    // The rest of the page reads itself again beside them, the messages once.
    expect(requests.lists).toHaveLength(before + 1);
    release();
  });

  it("finds the task behind fifty others", async () => {
    const others = Array.from({ length: 50 }, (_, at) =>
      requestTask({ id: `other-${String(at)}`, orderNo: "SO-20261109-0099" }),
    );
    const { dialog } = await sending({
      drafts: [request()],
      tasks: [...others, requestTask()],
    });
    expect(dialog).toHaveAccessibleDescription(
      `${LINE} Sending it also finishes your task.`,
    );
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
    await waitFor(() => {
      expect(toasts()).toEqual([
        {
          message: "Message sent to the test inbox",
          description: undefined,
          undo: false,
        },
      ]);
    });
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

  it("does not take a request with other quantities than today's for the one that was asked for", async () => {
    serveDrafts({
      drafts: [request({ status: "SENT", quantitiesNow: [NOW] })],
      tasks: [requestTask()],
    });
    const { queries } = renderMessages();
    await screen.findByRole("article");
    await settled(queries);
    expect(screen.queryByText(HINT)).toBeNull();
  });

  it("says how to finish the task where nothing can be sent", async () => {
    serveDrafts({ sendingEnabled: false, tasks: [requestTask()] });
    renderMessages();
    expect(
      await screen.findByText(
        "Sending is switched off here. Ask in another way, then press Mark as asked at the top of this page.",
      ),
    ).toBeVisible();
  });
});

describe("a request whose quantities are not today's", () => {
  const CHANGED =
    "The quantities in this request are not today's. Today they are:";
  const COVERED =
    "Our stock covers the whole order today, so the customer may not need to revise the PO.";

  it("says so on its card, and once more before it is sent", async () => {
    serveDrafts({ drafts: [request({ quantitiesNow: [NOW] })] });
    const user = userEvent.setup();
    renderMessages();
    const card = await screen.findByRole("article");
    expect(within(card).getByText(CHANGED)).toBeVisible();
    expect(within(card).getByRole("listitem")).toHaveTextContent(NOW);
    expect(await axeViolations(document.body)).toEqual([]);
    await user.click(within(card).getByRole("button", { name: "Send" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Send this message?",
    });
    // Read out with the question, and not only seen.
    expect(dialog).toHaveAccessibleDescription(
      `This exact text goes to the Mailpit test inbox. No customer receives it. ${CHANGED} ${NOW}`,
    );
    expect(within(dialog).getByRole("button", { name: "Send" })).toBeEnabled();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("keeps today's in sight while the person changes the text", async () => {
    serveDrafts({ drafts: [request({ quantitiesNow: [NOW] })] });
    const user = userEvent.setup();
    renderMessages();
    const card = await screen.findByRole("article");
    await user.click(within(card).getByRole("button", { name: "Edit" }));
    await within(card).findByLabelText("Message");
    expect(within(card).getByText(CHANGED)).toBeVisible();
    expect(within(card).getByRole("listitem")).toHaveTextContent(NOW);
  });

  it("says when our stock covers the order by now", async () => {
    serveDrafts({ drafts: [request({ quantitiesNow: [] })] });
    renderMessages();
    const card = await screen.findByRole("article");
    expect(within(card).getByText(COVERED)).toBeVisible();
    expect(within(card).queryByText(CHANGED)).toBeNull();
    expect(within(card).queryByRole("listitem")).toBeNull();
  });

  it("says nothing of a request with today's quantities, or of one that has left", async () => {
    serveDrafts({
      drafts: [
        request({ id: "r-now" }),
        request({ id: "r-sent", status: "SENT", quantitiesNow: [NOW] }),
      ],
    });
    renderMessages();
    expect(await screen.findAllByRole("article")).toHaveLength(2);
    expect(screen.queryByText(CHANGED)).toBeNull();
    expect(screen.queryByText(COVERED)).toBeNull();
  });
});

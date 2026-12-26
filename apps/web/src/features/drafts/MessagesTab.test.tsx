import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { beforeAll, describe, expect, it } from "vitest";
import { axeViolations } from "@/test/axe";
import { server } from "@/test/server";
import {
  aiDraft,
  draft,
  loadPageWords,
  renderMessages,
  serveDrafts,
  submittedDetail,
} from "./draftsTestKit";

beforeAll(async () => {
  // Not the drafts words: the panel has to fetch its own.
  await loadPageWords();
});

const panel = () =>
  screen.findByRole("heading", { name: "Messages to the customer" });
const tabNames = () =>
  screen.getAllByRole("tab").map((tab) => tab.textContent.replace(/\d+/g, ""));

describe("the Messages tab", () => {
  it("sits between Checks and Activity for a role that may read messages, and loads its own words", async () => {
    serveDrafts();
    renderMessages();
    expect(tabNames()).toEqual([
      "Lines",
      "Documents",
      "Checks",
      "Messages",
      "Activity",
      "Versions",
    ]);
    expect(await panel()).toBeVisible();
    expect(
      screen.getByText(
        "Every message goes to the Mailpit test inbox only. No customer receives it.",
      ),
    ).toBeVisible();
    // No raw key stands where a word should.
    expect(document.body.textContent).not.toContain("emptyNext");
    expect(
      await screen.findByText(
        "No message has been written for this order yet. Press New message to start one.",
      ),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "New message" })).toBeVisible();
    expect(
      screen.queryByRole("navigation", { name: "Pages of messages" }),
    ).toBeNull();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("is not there for a role without drafts.read, and its address opens Lines and asks for nothing", async () => {
    const requests = serveDrafts();
    renderMessages({ role: "WAREHOUSE" });
    expect(screen.queryByRole("tab", { name: "Messages" })).toBeNull();
    expect(screen.getByRole("tab", { name: /^Lines/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await new Promise((done) => setTimeout(done, 50));
    expect(requests.lists).toEqual([]);
  });

  it("asks for this order's messages, 50 to a page, and pages only when there are more", async () => {
    const requests = serveDrafts({ drafts: [draft()], total: 51 });
    const user = userEvent.setup();
    renderMessages();
    await screen.findByRole("article");
    expect(requests.lists[0]).toContain("subjectType=ORDER");
    expect(requests.lists[0]).toContain("pageSize=50");
    expect(requests.lists[0]).toContain("page=1");
    const pages = screen.getByRole("navigation", { name: "Pages of messages" });
    expect(within(pages).queryByRole("button", { name: "Newer" })).toBeNull();
    await user.click(within(pages).getByRole("button", { name: "Older" }));
    await waitFor(() => {
      expect(requests.lists.at(-1)).toContain("page=2");
    });
  });

  it("says it is loading, then why it failed with the trace id and Try again", async () => {
    const api = {
      fail: { list: { status: 500, code: "INTERNAL_ERROR" as const } },
    };
    serveDrafts(api);
    const user = userEvent.setup();
    renderMessages();
    await panel();
    expect(screen.getByText("Loading the messages")).toBeInTheDocument();
    const alert = await screen.findByRole("alert", undefined, {
      timeout: 8000,
    });
    expect(alert).toHaveTextContent("trace-drafts-1");
    api.fail = {} as typeof api.fail;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByText(/No message has been written/),
    ).toBeVisible();
  });

  it("says a refused list is refused", async () => {
    serveDrafts({ fail: { list: { status: 403, code: "FORBIDDEN" } } });
    renderMessages();
    expect(
      await screen.findByText("You do not have access to this"),
    ).toBeVisible();
  });

  it.each([
    [null, "This is a sample order of the synthetic demo set."],
    ["draft", "This order is still a draft"],
    ["void", "This order was voided."],
  ] as const)("says what an order in state %s allows", async (state, words) => {
    serveDrafts({ detail: submittedDetail({ captureState: state }) });
    renderMessages();
    expect(await screen.findByText(words, { exact: false })).toBeVisible();
    expect(screen.getByRole("button", { name: "New message" })).toBeVisible();
  });

  it("says nothing of the kind, and offers no revision, on a submitted order with stock", async () => {
    serveDrafts();
    renderMessages();
    await screen.findByText(/No message has been written/);
    expect(
      screen.queryByText(/sample order|still a draft|was voided/),
    ).toBeNull();
    expect(
      screen.queryByText("The order asks for more than is in stock."),
    ).toBeNull();
  });

  it("offers to ask for a revised PO when the order is short, with that kind chosen", async () => {
    serveDrafts({
      detail: submittedDetail({
        shortage: {
          itemNo: "I-0001",
          ordered: "5",
          availableStock: "2",
          shortBy: "3",
        },
        shortageCount: 1,
      }),
    });
    const user = userEvent.setup();
    renderMessages();
    expect(
      await screen.findByText("The order asks for more than is in stock."),
    ).toBeVisible();
    await user.click(
      screen.getByRole("button", { name: "Ask the customer for a revised PO" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "New message" });
    const revise = within(dialog).getByRole("radio", {
      name: "Request for a revised PO",
    });
    expect(revise).toBeChecked();
    expect(revise).toHaveFocus();
  });

  it.each<[string, "SUPPORT" | null, boolean]>([
    ["a cancelled or closed", null, false],
    ["a held", "SUPPORT", true],
  ])(
    "asks for a revised PO on %s order only while a team holds it",
    async (_, team, shown) => {
      serveDrafts({
        detail: submittedDetail({
          workflowStatus: team ? "Waiting for stock" : "Cancelled",
          workflowOwnerRole: team,
          shortage: {
            itemNo: "I-0001",
            ordered: "5",
            availableStock: "2",
            shortBy: "3",
          },
          shortageCount: 1,
        }),
      });
      renderMessages();
      await screen.findByText(/No message has been written/);
      expect(
        screen.queryByText("The order asks for more than is in stock.") !==
          null,
      ).toBe(shown);
    },
  );

  it("keeps focus on the panel's heading through a change of page", async () => {
    serveDrafts({ drafts: [draft()], total: 51 });
    const user = userEvent.setup();
    renderMessages();
    await user.click(await screen.findByRole("button", { name: "Older" }));
    expect(
      screen.getByRole("heading", { name: "Messages to the customer" }),
    ).toHaveFocus();
  });

  it("says sending is switched off, and draws no Send button, while the rest still works", async () => {
    serveDrafts({ drafts: [draft()], sendingEnabled: false });
    renderMessages();
    const card = await screen.findByRole("article");
    expect(
      screen.getByText(
        "Sending is switched off here. You can still write, edit and discard messages.",
      ),
    ).toBeVisible();
    expect(within(card).queryByRole("button", { name: "Send" })).toBeNull();
    expect(within(card).getByRole("button", { name: "Edit" })).toBeVisible();
    expect(within(card).getByRole("button", { name: "Discard" })).toBeVisible();
  });

  it("shows a role that may only read the messages no button it could not use, and says who can", async () => {
    serveDrafts({ drafts: [draft()] });
    renderMessages({ permissions: ["drafts.read", "orders.read"] });
    const card = await screen.findByRole("article");
    expect(
      screen.getByText("Support edits and sends these messages."),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "New message" })).toBeNull();
    for (const name of ["Edit", "Send", "Discard"]) {
      expect(within(card).queryByRole("button", { name }), name).toBeNull();
    }
  });

  it("gives a role that may edit but not send Edit and Discard only", async () => {
    serveDrafts({ drafts: [draft()] });
    renderMessages({
      permissions: ["drafts.read", "drafts.edit", "orders.read"],
    });
    const card = await screen.findByRole("article");
    expect(within(card).getByRole("button", { name: "Edit" })).toBeVisible();
    expect(within(card).queryByRole("button", { name: "Send" })).toBeNull();
    expect(
      screen.getByText("Support edits and sends these messages."),
    ).toBeVisible();
  });

  it("draws an AI draft with who asked, its three badges and its text as text", async () => {
    const body = "Hello\n<img src=x onerror=alert(1)>";
    serveDrafts({
      drafts: [
        aiDraft({
          body,
          editedById: "00000000-0000-4000-8000-000000000004",
          editedByName: "Dev Menon",
          editedAt: "2026-11-09T03:00:00.000Z",
        }),
      ],
    });
    renderMessages();
    const card = await screen.findByRole("article", { name: "Order update" });
    for (const badge of ["AI draft", "Mock AI", "Requires approval"]) {
      expect(within(card).getByText(badge)).toBeVisible();
    }
    expect(
      within(card).getByText("c-0001@customers.example.test"),
    ).toBeVisible();
    expect(
      within(card).getByText("Update on your order PO-7731"),
    ).toBeVisible();
    expect(
      within(card).getByText(/Drafted by the AI for Sara Tan, /),
    ).toBeVisible();
    expect(within(card).getByText(/Last edited by Dev Menon, /)).toBeVisible();
    // The markup a model wrote is read out as words and is no element.
    expect(
      within(card).getByText(/<img src=x onerror=alert\(1\)>/),
    ).toBeVisible();
    expect(card.querySelector("img")).toBeNull();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("names a real model instead of Mock AI, and says a person's draft was not sent", async () => {
    serveDrafts({
      drafts: [
        aiDraft({
          id: "33333333-3333-4333-8333-333333333333",
          ai: {
            provider: "anthropic",
            model: "a-real-model",
            mock: false,
            promptVersion: "1",
            traceId: "t",
          },
        }),
        draft({ draftedByName: null }),
      ],
    });
    renderMessages();
    const [real, person] = (await screen.findAllByRole("article")) as [
      HTMLElement,
      HTMLElement,
    ];
    expect(within(real).getByText("a-real-model")).toBeVisible();
    expect(within(real).queryByText("Mock AI")).toBeNull();
    expect(within(person).getByText("Not sent")).toBeVisible();
    expect(within(person).queryByText("Requires approval")).toBeNull();
    expect(
      within(person).getByText(/Drafted by an account that no longer exists, /),
    ).toBeVisible();
  });

  it("keeps a sent message read only, with who sent it and where it went", async () => {
    serveDrafts({
      drafts: [
        aiDraft({
          status: "SENT",
          sentById: "00000000-0000-4000-8000-000000000004",
          sentByName: "Sara Tan",
          sentAt: "2026-11-09T04:00:00.000Z",
        }),
      ],
    });
    renderMessages();
    const card = await screen.findByRole("article");
    expect(within(card).getByText("Sent")).toBeVisible();
    expect(within(card).getByText(/Your order is being packed/)).toBeVisible();
    expect(within(card).getByText(/Sent by Sara Tan, /)).toBeVisible();
    expect(
      within(card).getByText(
        "It went to the Mailpit test inbox. No customer received it.",
      ),
    ).toBeVisible();
    expect(within(card).queryByText("Requires approval")).toBeNull();
    expect(within(card).queryByRole("button")).toBeNull();
  });

  it("folds a discarded message, with who, when and why in sight", async () => {
    serveDrafts({
      drafts: [
        draft({
          status: "DISCARDED",
          discardedById: "00000000-0000-4000-8000-000000000004",
          discardedByName: "Sara Tan",
          discardedAt: "2026-11-09T05:00:00.000Z",
          discardReason: "Written twice",
        }),
      ],
    });
    const user = userEvent.setup();
    renderMessages();
    const card = await screen.findByRole("article");
    expect(within(card).getByText(/Discarded by Sara Tan, /)).toBeVisible();
    expect(within(card).getByText("Reason: Written twice")).toBeVisible();
    expect(within(card).queryByText(/Your order is being packed/)).toBeNull();
    const show = within(card).getByRole("button", { name: "Show the message" });
    expect(show).toHaveAttribute("aria-expanded", "false");
    await user.click(show);
    expect(within(card).getByText(/Your order is being packed/)).toBeVisible();
    expect(within(card).queryByRole("button", { name: "Send" })).toBeNull();
  });

  it("points to Mark as asked on a sent revision while that task is open", async () => {
    serveDrafts({
      drafts: [draft({ kind: "CUSTOMER_REVISE_PO", status: "SENT" })],
    });
    server.use(
      http.get("*/api/v1/workflows/tasks", () =>
        HttpResponse.json({
          data: [
            {
              id: "t-1",
              kind: "REQUEST_PO_REVISION",
              orderNo: "SO-20261109-0001",
            },
          ],
          meta: { page: 1, pageSize: 50, total: 1, mock: true },
        }),
      ),
    );
    renderMessages();
    expect(
      await screen.findByText(/mark it as asked at the top of this page/),
    ).toBeVisible();
  });
});

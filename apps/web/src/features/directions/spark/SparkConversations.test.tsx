import { waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { useSessionStore } from "@/stores/session";
import { sessionFor } from "@/test/fixtures";
import { server } from "@/test/server";
import {
  conversation,
  conversationIdOf,
  loadSparkWords,
  message,
  never,
  openPanel,
  panel,
  problemBody,
  reduceMotion,
  rowOf,
  serveSpark,
  signIn,
} from "./sparkTestKit";

beforeAll(loadSparkWords);

beforeEach(() => {
  reduceMotion();
  signIn("SUPPORT");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

type User = ReturnType<typeof userEvent.setup>;

async function ask(user: User, dialog: HTMLElement, question: string) {
  await user.type(
    within(dialog).getByRole("textbox", { name: "Ask Spark" }),
    `${question}{Enter}`,
  );
}

describe("the suggested questions", () => {
  it("offers the stock, the waiting orders and the person's own documents, and no sales question, to a role that may read orders", async () => {
    serveSpark();
    panel();
    const dialog = await openPanel();
    expect(
      within(dialog).getByRole("button", {
        name: "How many HP monitors do we have?",
      }),
    ).toBeVisible();
    expect(
      within(dialog).getByRole("button", {
        name: "Which orders are waiting for stock?",
      }),
    ).toBeVisible();
    expect(
      within(dialog).getByRole("button", {
        name: "Which of my documents need checking?",
      }),
    ).toBeVisible();
    // Spark has no tool for sales history, so it is not offered as a question.
    expect(
      within(dialog).queryByRole("button", { name: /sales moved/ }),
    ).toBeNull();
  });

  it("offers only how something is done to a role that may not read orders, as the others would be refused", async () => {
    useSessionStore.setState({
      status: "active",
      session: { ...sessionFor("SUPPORT"), permissions: ["spark.use"] },
    });
    serveSpark();
    panel();
    const dialog = await openPanel();
    const questions = within(dialog).getByRole("group", {
      name: "Suggested questions",
    });
    expect(
      within(questions)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["How do I upload a customer's PO?"]);
  });

  it.each([
    ["a role that may not upload", sessionFor("WAREHOUSE")],
    [
      "a sign-in that has no upload page",
      { ...sessionFor("SUPPORT"), demo: false },
    ],
  ])(
    "offers a page to open, and no search of uploads, to %s",
    async (_case, session) => {
      // As a build that people use has it: the upload page is there for a demo sign-in alone.
      vi.stubEnv("DEV", false);
      useSessionStore.setState({ status: "active", session });
      serveSpark();
      panel();
      const dialog = await openPanel();
      expect(
        within(dialog).getByRole("button", { name: "Open the orders page" }),
      ).toBeVisible();
      expect(
        within(dialog).queryByRole("button", { name: /my documents/ }),
      ).toBeNull();
    },
  );

  it("asks the question of the button it was pressed on", async () => {
    const calls = serveSpark();
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await user.click(
      within(dialog).getByRole("button", {
        name: "Which orders are waiting for stock?",
      }),
    );
    await within(dialog).findByText("An answer.");
    expect(calls.asked.map((asked) => asked.question)).toEqual([
      "Which orders are waiting for stock?",
    ]);
  });
});

describe("a conversation", () => {
  it("makes one for the first question, and goes on in it for the next", async () => {
    const calls = serveSpark();
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await ask(user, dialog, "First");
    await within(dialog).findByText("An answer.");
    await ask(user, dialog, "Second");
    await waitFor(() => {
      expect(calls.asked).toHaveLength(2);
    });
    expect(calls.created).toBe(1);
    expect(calls.asked.map((asked) => asked.conversationId)).toEqual([
      conversationIdOf(1),
      conversationIdOf(1),
    ]);
  });

  it("starts a new one from New conversation", async () => {
    const calls = serveSpark();
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await ask(user, dialog, "First");
    await within(dialog).findByText("An answer.");
    await user.click(
      within(dialog).getByRole("button", { name: "New conversation" }),
    );
    expect(within(dialog).queryByText("First")).toBeNull();
    await ask(user, dialog, "Third");
    await waitFor(() => {
      expect(calls.asked).toHaveLength(2);
    });
    expect(calls.created).toBe(2);
    expect(calls.asked.map((asked) => asked.conversationId)).toEqual([
      conversationIdOf(1),
      conversationIdOf(2),
    ]);
  });
});

describe("the recent conversations", () => {
  const stored = [
    conversation({
      id: conversationIdOf(7),
      title: "HP monitors",
      messageCount: 2,
    }),
    conversation({ id: conversationIdOf(8), title: null, messageCount: 1 }),
  ];

  it("says that they are on their way, to a screen reader too", async () => {
    serveSpark();
    server.use(http.get("*/api/v1/spark/conversations", () => never()));
    panel();
    const dialog = await openPanel();
    expect(
      within(dialog).getByText("Loading your recent conversations")
        .parentElement,
    ).toHaveRole("status");
  });

  it("lists the person's own, newest first as the API gives them, and says when each was last used", async () => {
    const ago = (days: number) =>
      new Date(Date.now() - days * 86_400_000).toISOString();
    serveSpark({
      list: [
        conversation({
          id: conversationIdOf(7),
          title: "HP monitors",
          createdAt: ago(5),
          updatedAt: ago(2),
        }),
        conversation({
          id: conversationIdOf(8),
          title: null,
          createdAt: ago(7),
          updatedAt: ago(7),
        }),
      ],
    });
    panel();
    const dialog = await openPanel();
    const first = await within(dialog).findByRole(
      "button",
      rowOf("HP monitors", "2 days ago"),
    );
    const list = within(dialog).getByRole("region", { name: "Recent" });
    expect(within(list).getAllByRole("button")).toEqual([
      first,
      within(list).getByRole(
        "button",
        rowOf("Untitled conversation", "last week"),
      ),
    ]);
  });

  it("opens one with its messages, and the next question goes on in it", async () => {
    const id = conversationIdOf(7);
    const calls = serveSpark({
      list: stored,
      read: () =>
        HttpResponse.json({
          data: {
            conversation: stored[0],
            messages: [
              message({
                conversationId: id,
                seq: 1,
                role: "USER",
                text: "Earlier question",
                provider: null,
              }),
              message({
                conversationId: id,
                seq: 2,
                text: "Earlier answer.",
                sources: [
                  {
                    kind: "item",
                    id: "I-0025",
                    label: "Item I-0025, HP Monitor",
                  },
                ],
              }),
            ],
          },
        }),
    });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await user.click(
      await within(dialog).findByRole("button", rowOf("HP monitors")),
    );
    expect(await within(dialog).findByText("Earlier question")).toBeVisible();
    expect(within(dialog).getByText("Earlier answer.")).toBeVisible();
    expect(within(dialog).getByText("Mock AI")).toBeVisible();
    expect(
      within(dialog).getByRole("link", { name: /^Item I-0025/ }),
    ).toBeVisible();
    await ask(user, dialog, "A follow-up");
    await waitFor(() => {
      expect(calls.asked).toHaveLength(1);
    });
    // It went on in the opened conversation and made none.
    expect(calls.asked[0]?.conversationId).toBe(id);
    expect(calls.created).toBe(0);
  });

  it("frees the list again when the conversation it opens holds no messages", async () => {
    serveSpark({
      list: stored,
      read: () =>
        HttpResponse.json({
          data: { conversation: stored[1], messages: [] },
        }),
    });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    const row = await within(dialog).findByRole(
      "button",
      rowOf("Untitled conversation"),
    );
    await user.click(row);
    await waitFor(() => {
      expect(within(dialog).queryByText(/Opening the conversation/)).toBeNull();
    });
    expect(row).toBeEnabled();
    expect(
      within(dialog).getByRole("button", rowOf("HP monitors")),
    ).toBeEnabled();
  });

  it("shows a question that has no answer yet as waiting, not as failed", async () => {
    const id = conversationIdOf(7);
    serveSpark({
      list: stored,
      read: () =>
        HttpResponse.json({
          data: {
            conversation: stored[0],
            messages: [
              message({
                conversationId: id,
                seq: 1,
                role: "USER",
                text: "Left hanging",
                provider: null,
              }),
            ],
          },
        }),
    });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await user.click(
      await within(dialog).findByRole("button", rowOf("HP monitors")),
    );
    expect(await within(dialog).findByText(/has no answer yet/)).toBeVisible();
    expect(
      within(dialog).queryByRole("button", { name: "Try again" }),
    ).toBeNull();
  });

  it("says so when a conversation cannot be opened, and stays on the list", async () => {
    serveSpark({
      list: stored,
      read: () => HttpResponse.json(problemBody("NOT_FOUND"), { status: 404 }),
    });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await user.click(
      await within(dialog).findByRole("button", rowOf("HP monitors")),
    );
    expect(
      await within(dialog).findByText("That conversation could not be opened."),
    ).toBeVisible();
    expect(
      within(dialog).getByRole("button", rowOf("HP monitors")),
    ).toBeEnabled();
  });

  it("shows nothing for a person with no conversations", async () => {
    serveSpark({ list: [] });
    panel();
    const dialog = await openPanel();
    await within(dialog).findByRole("textbox", { name: "Ask Spark" });
    await waitFor(() => {
      expect(
        within(dialog).queryByText("Loading your recent conversations"),
      ).toBeNull();
    });
    expect(within(dialog).queryByRole("region", { name: "Recent" })).toBeNull();
  });

  it("says so when the list cannot be read, and asks again on Try again", async () => {
    let failing = true;
    serveSpark({ list: stored });
    server.use(
      http.get("*/api/v1/spark/conversations", () =>
        failing
          ? HttpResponse.json(problemBody("INTERNAL_ERROR"), { status: 500 })
          : HttpResponse.json({
              data: stored,
              meta: { page: 1, pageSize: 5, total: 2 },
            }),
      ),
    );
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    expect(
      await within(dialog).findByText(
        "Your recent conversations could not be loaded.",
      ),
    ).toBeVisible();
    failing = false;
    await user.click(within(dialog).getByRole("button", { name: "Try again" }));
    expect(
      await within(dialog).findByRole("button", rowOf("HP monitors")),
    ).toBeVisible();
  });
});

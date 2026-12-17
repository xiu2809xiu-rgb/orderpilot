import { waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse } from "msw";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { SPARK_ERROR_CODES } from "@orderpilot/shared";
import { must } from "@/test/must";
import {
  loadSparkWords,
  never,
  openPanel,
  panel,
  problemBody,
  reduceMotion,
  result,
  serveSpark,
  signIn,
  thread,
} from "./sparkTestKit";

beforeAll(loadSparkWords);

beforeEach(() => {
  reduceMotion();
  signIn("SUPPORT");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

type User = ReturnType<typeof userEvent.setup>;

async function ask(user: User, dialog: HTMLElement, question: string) {
  await user.type(
    within(dialog).getByRole("textbox", { name: "Ask Spark" }),
    `${question}{Enter}`,
  );
}

const STOCK_STEP = {
  tool: "check_stock",
  status: "ran",
  durationMs: 12,
} as const;

describe("a question while Spark works", () => {
  it("shows the question at once, and the working line counts the seconds", async () => {
    serveSpark({ ask: () => never() });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await ask(user, dialog, "How many HP monitors do we have?");
    // The question is on screen before the server has said anything.
    expect(
      thread(dialog).getByText("How many HP monitors do we have?"),
    ).toBeVisible();
    const line = await within(dialog).findByRole("button", {
      name: /Working on it/,
    });
    expect(line).toHaveTextContent(/^Working on it\d+ s$/);
    expect(
      within(dialog).getByRole("img", { name: "Spark is working" }),
    ).toBeVisible();
    // No answer, and no label of who wrote one, until there is an answer.
    expect(thread(dialog).queryByText("Mock AI")).toBeNull();
  });
});

describe("an answer", () => {
  it("says who wrote it: Mock AI for the mock, with the lookups and what they read", async () => {
    serveSpark({
      ask: (question) =>
        HttpResponse.json(
          {
            data: result(question, {
              text: "There are 1,020 available.",
              steps: [STOCK_STEP],
              sources: [
                {
                  kind: "item",
                  id: "I-0025",
                  label: "Item I-0025, HP Monitor",
                },
              ],
            }),
          },
          { status: 201 },
        ),
    });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await ask(user, dialog, "How many HP monitors do we have?");
    expect(await thread(dialog).findByText(/1,020 available/)).toBeVisible();
    expect(thread(dialog).getByText("Mock AI")).toBeVisible();
    // The thought line says how many lookups, and opens onto each in words.
    const line = within(dialog).getByRole("button", { name: /Made 1 lookup/ });
    await user.click(line);
    expect(thread(dialog).getByText("Looked up the stock")).toBeVisible();
    const chip = within(dialog).getByRole("link", { name: /^Item I-0025/ });
    expect(chip).toHaveAttribute("href", "/master-data/items/I-0025");
    expect(chip).toHaveTextContent("Item I-0025, HP Monitor");
    // Named by the words it shows; where it goes is its description.
    expect(chip).toHaveAccessibleDescription("Open item I-0025");
  });

  it("names a model by its own name, and is not called Mock AI", async () => {
    serveSpark({
      ask: (question) =>
        HttpResponse.json(
          {
            data: result(question, {
              text: "Fine.",
              provider: {
                provider: "gemini",
                model: "gemini-test-model",
                mock: false,
              },
            }),
          },
          { status: 201 },
        ),
    });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await ask(user, dialog, "Hello");
    expect(await thread(dialog).findByText("gemini-test-model")).toBeVisible();
    expect(thread(dialog).queryByText("Mock AI")).toBeNull();
  });

  it("links an order and an item to the app's own pages, and a kind with no page to nothing", async () => {
    serveSpark({
      ask: (question) =>
        HttpResponse.json(
          {
            data: result(question, {
              text: "Looked.",
              sources: [
                {
                  kind: "order",
                  id: "SO-20261102-0001",
                  label: "Order SO-20261102-0001",
                },
                {
                  kind: "item",
                  id: "I-0025",
                  label: "Item I-0025, HP Monitor",
                },
                { kind: "kpi", id: "late-orders", label: "Late orders" },
              ],
            }),
          },
          { status: 201 },
        ),
    });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await ask(user, dialog, "Look");
    await thread(dialog).findByText("Looked.");
    expect(
      within(dialog).getByRole("link", { name: /^Order SO-20261102-0001/ }),
    ).toHaveAttribute("href", "/orders/SO-20261102-0001");
    expect(
      within(dialog).getByRole("link", { name: /^Item I-0025/ }),
    ).toHaveAttribute("href", "/master-data/items/I-0025");
    // A kind with no page of its own is a label.
    expect(thread(dialog).getByText("Late orders")).toBeVisible();
    expect(within(dialog).getAllByRole("link")).toHaveLength(2);
  });

  it("shows the text as plain text with its line breaks: no markup, no link from the model's words", async () => {
    const text =
      "Line one <b>bold</b> [a link](https://example.test)\nLine two <img src=x>";
    serveSpark({
      ask: (question) =>
        HttpResponse.json(
          { data: result(question, { text }) },
          { status: 201 },
        ),
    });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await ask(user, dialog, "Say something");
    const paragraph = must(
      (await thread(dialog).findByText(/Line one/)).closest("p"),
    );
    expect(paragraph.textContent).toContain(text);
    expect(paragraph).toHaveClass("whitespace-pre-line");
    expect(paragraph.querySelector("b, img, a")).toBeNull();
    expect(within(dialog).queryByRole("link")).toBeNull();
  });

  it("says that a lookup was refused or failed, and names a tool it does not know only generally", async () => {
    serveSpark({
      ask: (question) =>
        HttpResponse.json(
          {
            data: result(question, {
              text: "Partly.",
              steps: [
                { tool: "check_stock", status: "refused" },
                { tool: "find_orders", status: "failed" },
                { tool: "get_order", status: "ran" },
                { tool: "constructor", status: "ran" },
              ],
            }),
          },
          { status: 201 },
        ),
    });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await ask(user, dialog, "Try three");
    await user.click(
      await within(dialog).findByRole("button", { name: /Made 4 lookups/ }),
    );
    for (const words of [
      "Was not allowed to look up the stock",
      "Could not search the orders",
      "Read the order",
      "Used a tool",
    ]) {
      expect(thread(dialog).getByText(words)).toBeVisible();
    }
  });

  it("says an answer made no lookup in words, not as 0 lookups", async () => {
    serveSpark({
      ask: (question) =>
        HttpResponse.json(
          { data: result(question, { text: "From what I know.", steps: [] }) },
          { status: 201 },
        ),
    });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await ask(user, dialog, "Anything?");
    expect(await thread(dialog).findByText("From what I know.")).toBeVisible();
    expect(thread(dialog).getByText("Answered without a lookup")).toBeVisible();
    expect(thread(dialog).queryByText(/Made 0 lookups/)).toBeNull();
  });

  it("is said aloud once, in a polite live region, and the next answer takes its place", async () => {
    let n = 0;
    serveSpark({
      ask: (question) => {
        n += 1;
        return HttpResponse.json(
          { data: result(question, { text: `Answer number ${String(n)}.` }) },
          { status: 201 },
        );
      },
    });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await ask(user, dialog, "First");
    await thread(dialog).findByText("Answer number 1.");
    const live = () =>
      within(dialog)
        .getAllByRole("status")
        .filter((node) => node.textContent.includes("Spark answered: Answer"));
    await waitFor(() => {
      expect(live()).toHaveLength(1);
    });
    expect(live()[0]).toHaveTextContent("Spark answered: Answer number 1.");
    await ask(user, dialog, "Second");
    await thread(dialog).findByText("Answer number 2.");
    await waitFor(() => {
      expect(live()).toHaveLength(1);
    });
    expect(live()[0]).toHaveTextContent("Spark answered: Answer number 2.");
  });

  it("leaves focus in the input after sending and after the answer arrives", async () => {
    serveSpark();
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    const field = within(dialog).getByRole("textbox", { name: "Ask Spark" });
    await ask(user, dialog, "Hello");
    expect(field).toHaveFocus();
    await thread(dialog).findByText("An answer.");
    expect(field).toHaveFocus();
  });
});

describe("an answer that failed", () => {
  it.each(SPARK_ERROR_CODES)(
    "says in words why, for %s, and asks again on Try again",
    async (code) => {
      let calls = 0;
      serveSpark({
        ask: (question) => {
          calls += 1;
          return HttpResponse.json(
            {
              data:
                calls === 1
                  ? result(question, {
                      status: "FAILED",
                      errorCode: code,
                      provider: null,
                    })
                  : result(question, { text: "Better now." }),
            },
            { status: 201 },
          );
        },
      });
      const user = userEvent.setup();
      panel();
      const dialog = await openPanel();
      await ask(user, dialog, "Will it fail?");
      const words = {
        refused: /a lookup it needed was refused/,
        timeout: /took too long/,
        "provider-error": /AI service did not answer/,
        ai_key_refused: /AI service refused the key.*System admin.*probe/,
        "invalid-output": /could not be read/,
        "too-many-steps": /too many lookups/,
        "daily-limit": /reached its limit for today.*System admin/,
        internal: /Something went wrong/,
        abandoned: /never answered/,
      }[code];
      expect(await thread(dialog).findByText(words)).toBeVisible();
      expect(thread(dialog).queryByText("Mock AI")).toBeNull();
      // No lookups were made, so nothing says it was answered, and the thread
      // holds no live region of its own: the panel's one says it.
      expect(
        thread(dialog).queryByText("Answered without a lookup"),
      ).toBeNull();
      expect(thread(dialog).queryByRole("status")).toBeNull();
      await user.click(
        within(dialog).getByRole("button", { name: "Try again" }),
      );
      expect(await thread(dialog).findByText("Better now.")).toBeVisible();
      // The failed turn was replaced in its place, not added to.
      expect(thread(dialog).getAllByText("Will it fail?")).toHaveLength(1);
      expect(calls).toBe(2);
    },
  );
});

describe("an answer that failed after a lookup", () => {
  it("still shows the lookup it made, without saying it answered", async () => {
    serveSpark({
      ask: (question) =>
        HttpResponse.json(
          {
            data: result(question, {
              status: "FAILED",
              errorCode: "timeout",
              provider: null,
              steps: [STOCK_STEP],
            }),
          },
          { status: 201 },
        ),
    });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await ask(user, dialog, "A slow one");
    expect(await thread(dialog).findByText(/took too long/)).toBeVisible();
    expect(
      within(dialog).getByRole("button", { name: /Made 1 lookup/ }),
    ).toBeVisible();
  });
});

describe("a call that did not work", () => {
  it("shows the error state with Try again and the trace id for a server error", async () => {
    let calls = 0;
    serveSpark({
      ask: (question) => {
        calls += 1;
        return calls === 1
          ? HttpResponse.json(problemBody("INTERNAL_ERROR", "trace-5xx-1"), {
              status: 500,
            })
          : HttpResponse.json(
              { data: result(question, { text: "Back." }) },
              { status: 201 },
            );
      },
    });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await ask(user, dialog, "Anything");
    expect(
      await thread(dialog).findByText(
        "Spark could not be reached, so there is no answer.",
      ),
    ).toBeVisible();
    expect(thread(dialog).getByText("Trace id: trace-5xx-1")).toBeVisible();
    await user.click(within(dialog).getByRole("button", { name: "Try again" }));
    expect(await thread(dialog).findByText("Back.")).toBeVisible();
    expect(thread(dialog).queryByText(/Trace id/)).toBeNull();
  });

  it("shows the same state when the network is down", async () => {
    serveSpark({ ask: () => HttpResponse.error() });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await ask(user, dialog, "Anything");
    expect(
      await thread(dialog).findByText(/could not be reached/),
    ).toBeVisible();
    expect(thread(dialog).getByText(/^Trace id: /)).toBeVisible();
    expect(
      within(dialog).getByRole("button", { name: "Try again" }),
    ).toBeVisible();
  });

  it("says a role that may not ask cannot, and offers no Try again", async () => {
    serveSpark({
      ask: () => HttpResponse.json(problemBody("FORBIDDEN"), { status: 403 }),
    });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await ask(user, dialog, "Anything");
    expect(
      await thread(dialog).findByText("Your role is not allowed to ask Spark."),
    ).toBeVisible();
    expect(
      within(dialog).queryByRole("button", { name: "Try again" }),
    ).toBeNull();
  });

  it("says when to try again after too many questions, from the Retry-After header", async () => {
    serveSpark({
      ask: () =>
        HttpResponse.json(problemBody("RATE_LIMITED"), {
          status: 429,
          headers: { "Retry-After": "12" },
        }),
    });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await ask(user, dialog, "Anything");
    expect(
      await thread(dialog).findByText(
        "You have asked a lot of questions. Try again in 12 seconds.",
      ),
    ).toBeVisible();
  });

  it("says to try again later when the limit has no wait to name, as the daily limit has none", async () => {
    serveSpark({
      ask: () =>
        HttpResponse.json(problemBody("RATE_LIMITED"), { status: 429 }),
    });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await ask(user, dialog, "Anything");
    expect(
      await thread(dialog).findByText(
        "You have reached the limit of questions for now. Try again later.",
      ),
    ).toBeVisible();
  });

  it("says Spark is still answering the last question when the conversation is busy", async () => {
    serveSpark({
      ask: () => HttpResponse.json(problemBody("CONFLICT"), { status: 409 }),
    });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await ask(user, dialog, "Anything");
    expect(
      await thread(dialog).findByText(
        "Spark is still answering your last question. Try again in a moment.",
      ),
    ).toBeVisible();
  });
});

describe("Stop", () => {
  it("aborts the request and says the turn was stopped, and the orb is ready again", async () => {
    const calls = serveSpark({ ask: () => never() });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await ask(user, dialog, "A slow one");
    const stop = await within(dialog).findByRole("button", {
      name: "Stop answering",
    });
    await user.click(stop);
    expect(
      await thread(dialog).findByText(/You stopped this question/),
    ).toBeVisible();
    await waitFor(() => {
      expect(calls.aborted).toBe(true);
    });
    expect(
      within(dialog).getByRole("img", { name: "Spark is ready" }),
    ).toBeVisible();
    expect(
      within(dialog).queryByRole("button", { name: "Stop answering" }),
    ).toBeNull();
  });

  it("is reachable by keyboard", async () => {
    serveSpark({ ask: () => never() });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await ask(user, dialog, "A slow one");
    const stop = await within(dialog).findByRole("button", {
      name: "Stop answering",
    });
    stop.focus();
    await user.keyboard("{Enter}");
    expect(
      await thread(dialog).findByText(/You stopped this question/),
    ).toBeVisible();
    // Stop turns into a disabled Send: focus goes back to the field, not to the body.
    expect(
      within(dialog).getByRole("textbox", { name: "Ask Spark" }),
    ).toHaveFocus();
  });
});

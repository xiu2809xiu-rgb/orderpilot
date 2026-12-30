import { act, waitFor, within } from "@testing-library/react";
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
  vi.useRealTimers();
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
    const mark = within(dialog).getByRole("img", { name: "Spark is working" });
    expect(mark).toBeVisible();
    expect(mark).toHaveAttribute("data-state", "thinking");
    // Under the name too, where a screen reader is told of the change.
    expect(
      within(dialog).getByText("Working on it", { selector: "[role=status]" }),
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

  it("shows the page of the help guide an answer came from, apart from the records", async () => {
    serveSpark({
      ask: (question) =>
        HttpResponse.json(
          {
            data: result(question, {
              text: "Press Raise SPR on your task.",
              steps: [{ tool: "search_help", status: "ran", durationMs: 3 }],
              sources: [
                {
                  kind: "item",
                  id: "I-0025",
                  label: "Item I-0025, HP Monitor",
                },
                { kind: "help", id: "raise-spr", label: "Raise an SPR" },
              ],
            }),
          },
          { status: 201 },
        ),
    });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await ask(user, dialog, "How do I raise an SPR?");
    await thread(dialog).findByText("Press Raise SPR on your task.");
    const chip = within(dialog).getByRole("link", { name: /^Raise an SPR/ });
    expect(chip).toHaveAttribute(
      "href",
      "/settings?section=help&topic=raise-spr",
    );
    expect(chip).toHaveAccessibleDescription(
      "Open this page of the help guide",
    );
    const under = (heading: string) =>
      within(must(within(dialog).getByText(heading).parentElement))
        .getAllByRole("link")
        .map((link) => link.getAttribute("href"));
    expect(under("From the help guide")).toEqual([
      "/settings?section=help&topic=raise-spr",
    ]);
    expect(under("Sources Spark looked at")).toEqual([
      "/master-data/items/I-0025",
    ]);
    await user.click(
      within(dialog).getByRole("button", { name: /Made 1 lookup/ }),
    );
    expect(thread(dialog).getByText("Looked in the help guide")).toBeVisible();
  });

  it("keeps raw HTML, a markdown link and an image as text: no element, no link from the model's words", async () => {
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
    expect(paragraph.textContent).toContain(
      "Line one <b>bold</b> [a link](https://example.test)",
    );
    expect(paragraph.textContent).toContain("Line two <img src=x>");
    expect(paragraph.querySelector("br")).not.toBeNull();
    expect(paragraph.querySelector("b, img, a")).toBeNull();
    expect(within(dialog).queryByRole("link")).toBeNull();
  });

  it("draws the markdown subset as bold, a list and code, with no mark left", async () => {
    const text =
      "**What I can do:**\n- **Stock:** 12 on hand\n- Part `P-1`\n\n1. first\n2. second";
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
    await ask(user, dialog, "What can you do?");
    const answer = must(
      (await thread(dialog).findByText("What I can do:")).closest(
        "[data-spark-answer]",
      ),
    );
    expect(must(answer.querySelector("strong")).textContent).toBe(
      "What I can do:",
    );
    const bullets = must(answer.querySelector("ul"));
    expect(within(bullets).getAllByRole("listitem")).toHaveLength(2);
    expect(must(answer.querySelector("ol")).children).toHaveLength(2);
    expect(must(answer.querySelector("code")).textContent).toBe("P-1");
    expect(answer.textContent).not.toMatch(/\*\*|`/u);
    // No list or paragraph sits inside the wrong parent.
    expect(
      answer.querySelector("p ul, p ol, span ul, span ol, p p"),
    ).toBeNull();
  });

  it("makes a vouched record number in the text a link to the server's route, and no other", async () => {
    const text =
      "Order **SO-20261210-0001** holds I-0025. Not I-0026, and not I-00251.";
    serveSpark({
      ask: (question) =>
        HttpResponse.json(
          {
            data: result(question, {
              text,
              sources: [
                {
                  kind: "order",
                  id: "SO-20261210-0001",
                  label: "Order SO-20261210-0001",
                },
                { kind: "item", id: "I-0025", label: "Item I-0025, Monitor" },
              ],
            }),
          },
          { status: 201 },
        ),
    });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await ask(user, dialog, "Which order?");
    const prose = must((await thread(dialog).findByText(/holds/)).closest("p"));
    const links = within(prose).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/orders/SO-20261210-0001",
      "/master-data/items/I-0025",
    ]);
    expect(within(prose).queryByRole("link", { name: /I-0026/u })).toBeNull();
    expect(prose.textContent).toContain("Not I-0026, and not I-00251.");
    // The chips are still there, one for each source.
    expect(within(dialog).getAllByRole("link")).toHaveLength(4);
  });

  it("makes no link in the text when Spark looked at nothing", async () => {
    serveSpark({
      ask: (question) =>
        HttpResponse.json(
          { data: result(question, { text: "Item I-0025 is fine." }) },
          { status: 201 },
        ),
    });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await ask(user, dialog, "Anything?");
    await thread(dialog).findByText(/Item I-0025 is fine/);
    expect(within(dialog).queryByRole("link")).toBeNull();
  });

  it("draws only the badge and the sources for an answer with no text", async () => {
    serveSpark({
      ask: (question) =>
        HttpResponse.json(
          {
            data: result(question, {
              text: "",
              sources: [{ kind: "item", id: "I-0025", label: "Item I-0025" }],
            }),
          },
          { status: 201 },
        ),
    });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await ask(user, dialog, "Empty?");
    expect(
      await thread(dialog).findByRole("link", { name: /Item I-0025/u }),
    ).toBeVisible();
    expect(thread(dialog).queryByText(/Spark answered/u)).toBeNull();
  });

  it("says the answer aloud without its marks, the items of a list one after another", async () => {
    serveSpark({
      ask: (question) =>
        HttpResponse.json(
          {
            data: result(question, {
              text: "**Stock:**\n- one\n- two\n- three",
            }),
          },
          { status: 201 },
        ),
    });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await ask(user, dialog, "List");
    await thread(dialog).findByText("one");
    const aloud = must(
      within(dialog)
        .getAllByRole("status")
        .find((node) => node.textContent.startsWith("Spark answered")),
    );
    expect(aloud).toHaveTextContent("Spark answered: Stock: one. two. three");
    expect(aloud.textContent).not.toMatch(/\*|-/u);
  });

  it("writes an answer in word by word with its structure, and never a bare mark", async () => {
    // The words come by an interval, and only when the test says so.
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const nextWords = () => {
      act(() => {
        vi.advanceTimersByTime(38);
      });
    };
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    serveSpark({
      ask: (question) =>
        HttpResponse.json(
          {
            data: result(question, {
              text: "**One two** three\n- four five\n- six seven",
            }),
          },
          { status: 201 },
        ),
    });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await ask(user, dialog, "Write");
    const writer = await thread(dialog).findByText("Mock AI");
    const answer = must(writer.closest<HTMLElement>("[data-spark-answer]"));
    // Mid-way: the bold part is there, the list is not, and no mark shows.
    nextWords();
    expect(within(answer).getByText("One two").tagName).toBe("STRONG");
    expect(answer.textContent).not.toMatch(/\*|^-/mu);
    expect(answer.querySelector("li")).toBeNull();
    for (const words of ["four", "four five", "four five"]) {
      nextWords();
      expect(must(answer.querySelector("li"))).toHaveTextContent(words);
      expect(answer.textContent).not.toMatch(/\*|^-/mu);
    }
    expect(within(answer).getAllByRole("listitem")).toHaveLength(2);
    expect(within(answer).getByText("six seven")).toBeVisible();
  });

  it("does not let the page's own paragraph styles reach a draft reply: its text is never passed through the renderer", async () => {
    // A draft is a card with fields a person edits and copies; it is built from
    // facts, not from the model's text, so marks in a field stay as typed.
    const { DraftReply } = await import("./answers/DraftReply");
    const { render, screen } = await import("@testing-library/react");
    render(
      <DraftReply description="**Panel** `x`" part="P-1" now={5} due={0} />,
    );
    const fields = screen.getAllByRole("textbox");
    const written = fields
      .map((field) => (field as HTMLInputElement).value)
      .join("\n");
    expect(written).toContain("**Panel** `x`");
    expect(document.querySelector("strong, code")).toBeNull();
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

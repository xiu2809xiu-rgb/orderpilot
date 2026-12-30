import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { tokenSpring } from "@/components/kit/spring";
import { axeViolations } from "@/test/axe";
import { must } from "@/test/must";
import SparkPanel from "./SparkPanel";
import {
  loadSparkWords,
  openPanel,
  panel,
  reduceMotion,
  result,
  serveSpark,
  signIn,
  thread,
} from "./sparkTestKit";
import { HttpResponse } from "msw";

beforeAll(loadSparkWords);

beforeEach(() => {
  reduceMotion();
  signIn("SUPPORT");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const STOCK_QUESTION = "How many HP monitors do we have?";

/** The panel on its own route, open or closed, to open and close it again. */
function tree(open: boolean) {
  return (
    <MemoryRouter initialEntries={["/directions/spectra/home"]}>
      <Routes>
        <Route
          path="/directions/:direction/:screen"
          element={<SparkPanel open={open} onOpenChange={vi.fn()} />}
        />
      </Routes>
    </MemoryRouter>
  );
}

describe("the Spark panel", () => {
  it("opens on a welcome with the orb and the suggested questions, and says it is an AI that can be wrong", async () => {
    serveSpark();
    panel();
    const dialog = await openPanel();
    expect(
      within(dialog).getByRole("img", { name: "Spark is ready" }),
    ).toBeVisible();
    expect(
      within(dialog).getByRole("button", { name: STOCK_QUESTION }),
    ).toBeVisible();
    expect(
      within(dialog).getByText(
        "Spark is an AI and can be wrong. It changes nothing.",
      ),
    ).toBeVisible();
    // The old preview words are gone: answers are real, and each says who wrote it.
    expect(within(dialog).queryByText(/scripted/i)).toBeNull();
    expect(within(dialog).queryByText(/No AI model is connected/)).toBeNull();
  });

  it("begins with what it can be asked, and nothing stands between that and the questions", async () => {
    serveSpark();
    panel();
    const dialog = await openPanel();
    const heading = within(dialog).getByRole("heading", {
      level: 3,
      name: "Ask about orders, stock or the app",
    });
    const questions = within(dialog).getByRole("group", {
      name: "Suggested questions",
    });
    expect(heading.nextElementSibling).toBe(questions);
    expect(within(questions).getAllByRole("button")).toHaveLength(4);
  });

  it("names its field on the field itself, and tells a screen reader the keys", async () => {
    serveSpark();
    panel();
    const dialog = await openPanel();
    const field = within(dialog).getByRole("textbox", { name: "Ask Spark" });
    expect(field).toHaveAttribute("placeholder", "Ask Spark");
    expect(field).toHaveAccessibleDescription(
      "Enter sends. Shift and Enter start a new line.",
    );
    // The label and the keys are for a screen reader: the panel shows the words once.
    expect(
      within(dialog).getByText("Ask Spark", { selector: "label" }),
    ).toHaveClass("sr-only");
    expect(within(dialog).getByText(/^Enter sends\./)).toHaveClass("sr-only");
  });

  it("offers a new conversation only while there is one to leave", async () => {
    serveSpark();
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    const fresh = { name: "New conversation" };
    expect(within(dialog).queryByRole("button", fresh)).toBeNull();
    await user.click(
      within(dialog).getByRole("button", { name: STOCK_QUESTION }),
    );
    await user.click(await within(dialog).findByRole("button", fresh));
    expect(within(dialog).queryByRole("button", fresh)).toBeNull();
    expect(
      within(dialog).getByRole("heading", {
        name: "Ask about orders, stock or the app",
      }),
    ).toBeVisible();
  });

  it("draws the working line quieter than the answer it leads to", async () => {
    serveSpark({
      ask: (question) =>
        HttpResponse.json(
          {
            data: result(question, {
              text: "It is 1,020.",
              steps: [{ tool: "check_stock", status: "ran" }],
            }),
          },
          { status: 201 },
        ),
    });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    await user.click(
      within(dialog).getByRole("button", { name: STOCK_QUESTION }),
    );
    const answer = await thread(dialog).findByText(/It is 1,020\./);
    // The colour is on the answer's box, which holds its paragraphs.
    expect(must(answer.closest(".text-foreground"))).toBeVisible();
    const line = must(
      must(answer.closest("[data-spark-answer]")).querySelector<HTMLElement>(
        "button[aria-expanded]",
      ),
    );
    // Found by their words, so that an icon or a span added to the line does
    // not move them.
    const label = within(line).getByText("Made 1 lookup");
    const timer = within(line).getByText(/^\d+\.\d s$/);
    expect(label).toHaveClass("text-muted-foreground");
    expect(label).not.toHaveClass("text-foreground");
    expect(timer).toHaveClass("text-faint-foreground");
  });

  it("hands its style sheet the spring of the page's own tokens", async () => {
    serveSpark();
    panel();
    const { style } = await openPanel();
    const { css, ms } = tokenSpring();
    expect(style.getPropertyValue("--spark-ease")).toBe(css);
    expect(style.getPropertyValue("--spark-ms")).toBe(`${String(ms)}ms`);
  });

  it("closes from its button", async () => {
    serveSpark();
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    panel(onOpenChange);
    const dialog = await openPanel();
    await user.click(
      within(dialog).getByRole("button", { name: "Close Spark" }),
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("maximises like a window and restores, from its button or a double click on its head", async () => {
    serveSpark();
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    expect(dialog).toHaveAttribute("data-maximised", "false");
    await user.click(
      within(dialog).getByRole("button", { name: "Maximise Spark" }),
    );
    expect(dialog).toHaveAttribute("data-maximised", "true");
    // Restore is the same button, now with two squares.
    await user.click(
      within(dialog).getByRole("button", {
        name: "Restore Spark to its side panel",
      }),
    );
    expect(dialog).toHaveAttribute("data-maximised", "false");
    // A double click on the head, as on a window's title bar.
    await user.dblClick(within(dialog).getByRole("heading", { name: "Spark" }));
    expect(dialog).toHaveAttribute("data-maximised", "true");
    // A double click on a button is two clicks on it, never a resize as well.
    await user.dblClick(
      within(dialog).getByRole("button", {
        name: "Restore Spark to its side panel",
      }),
    );
    expect(dialog).toHaveAttribute("data-maximised", "true");
  });

  it("keeps its size when it is closed and opened again", async () => {
    serveSpark();
    const user = userEvent.setup();
    const view = render(tree(true));
    const dialog = await openPanel();
    await user.click(
      within(dialog).getByRole("button", { name: "Maximise Spark" }),
    );
    view.rerender(tree(false));
    expect(screen.queryByRole("dialog")).toBeNull();
    view.rerender(tree(true));
    expect(await openPanel()).toHaveAttribute("data-maximised", "true");
  });

  it("keeps the head, the thread and the input as three parts through three questions", async () => {
    serveSpark();
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    const field = within(dialog).getByRole("textbox", { name: "Ask Spark" });
    for (const [index, question] of ["One", "Two", "Three"].entries()) {
      await user.type(field, `${question}{Enter}`);
      await waitFor(() => {
        expect(within(dialog).getAllByText("Mock AI")).toHaveLength(index + 1);
      });
      // The input is the last part of the panel, and the thread lies in the one region that scrolls.
      expect(dialog.children).toHaveLength(3);
      expect(dialog.lastElementChild).toContainElement(field);
      const region = within(dialog)
        .getByRole("list", { name: "Conversation with Spark" })
        .closest(".spark-scroll");
      expect(region).toBe(dialog.children[1]);
      expect(region?.className).toContain("overflow-y-auto");
      expect(region?.className).toContain("min-h-0");
    }
  });

  it("keeps what is typed when the panel is closed and opened again, and empties it on send and on a new conversation", async () => {
    serveSpark();
    const user = userEvent.setup();
    const view = render(tree(true));
    const field = async () =>
      within(await openPanel()).getByRole("textbox", { name: "Ask Spark" });
    await user.type(await field(), "half a quest");
    view.rerender(tree(false));
    expect(screen.queryByRole("dialog")).toBeNull();
    view.rerender(tree(true));
    expect(await field()).toHaveValue("half a quest");
    // Sending empties it: closed and opened again, it is still empty.
    await user.clear(await field());
    await user.type(await field(), `${STOCK_QUESTION}{Enter}`);
    await screen.findByText("An answer.");
    view.rerender(tree(false));
    view.rerender(tree(true));
    expect(await field()).toHaveValue("");
    // A new conversation empties it too, and puts focus in the field.
    await user.type(await field(), "another draft");
    await user.click(screen.getByRole("button", { name: "New conversation" }));
    expect(await field()).toHaveValue("");
    expect(await field()).toHaveFocus();
    expect(screen.queryByText("An answer.")).toBeNull();
  });

  it("puts focus in the field when it opens, and keeps it there after a suggestion is pressed", async () => {
    serveSpark();
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    const field = within(dialog).getByRole("textbox", { name: "Ask Spark" });
    expect(field).toHaveFocus();
    // The suggestion's button goes with the welcome, and focus must not go with it.
    await user.click(
      within(dialog).getByRole("button", { name: STOCK_QUESTION }),
    );
    await within(dialog).findByText("An answer.");
    expect(field).toHaveFocus();
  });

  it("has no accessibility violations, empty, with an answer, and with a failure", async () => {
    let calls = 0;
    serveSpark({
      ask: (question) => {
        calls += 1;
        return HttpResponse.json(
          {
            data:
              calls === 1
                ? result(question, {
                    text: "It is 1,020.",
                    steps: [{ tool: "check_stock", status: "ran" }],
                    sources: [
                      {
                        kind: "item",
                        id: "I-0025",
                        label: "Item I-0025, HP Monitor",
                      },
                    ],
                  })
                : result(question, {
                    status: "FAILED",
                    errorCode: "timeout",
                    provider: null,
                  }),
          },
          { status: 201 },
        );
      },
    });
    const user = userEvent.setup();
    panel();
    const dialog = await openPanel();
    expect(await axeViolations(dialog)).toEqual([]);
    await user.click(
      within(dialog).getByRole("button", { name: STOCK_QUESTION }),
    );
    await within(dialog).findByRole("link", { name: /^Item I-0025/ });
    expect(await axeViolations(dialog)).toEqual([]);
    await user.type(
      within(dialog).getByRole("textbox", { name: "Ask Spark" }),
      "Again{Enter}",
    );
    await thread(dialog).findByText(/took too long/);
    expect(await axeViolations(dialog)).toEqual([]);
  }, 30_000);
});

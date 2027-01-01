import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { anyFormDirty } from "@/lib/dirty-forms";
import { axeViolations } from "@/test/axe";
import { FakeResizeObserver } from "@/test/fakeResizeObserver";
import { held } from "@/test/held";
import { must } from "@/test/must";
import {
  button,
  fieldList,
  live,
  liveSays,
  loadWords,
  mountReview,
  rowOf,
  screen,
  signIn,
  waitFor,
  within,
} from "./reviewMount";
import { serveReview } from "./reviewHarness";

beforeAll(loadWords);
beforeEach(() => {
  FakeResizeObserver.width = 480;
});
afterEach(() => {
  signIn(null);
});

describe("deciding a field", () => {
  it("gives each row Confirm and Edit, named by its field and line, and Confirm only where the value may stand", async () => {
    serveReview();
    mountReview();
    expect(await button("Confirm PO number")).toBeEnabled();
    expect(
      screen.getByRole("button", { name: "Edit PO number" }),
    ).toBeEnabled();
    expect(
      screen.getByRole("button", { name: "Confirm part number, line 1" }),
    ).toBeEnabled();
    // No value to confirm, and text read from hidden words: Edit only.
    expect(
      screen.getByRole("button", { name: "Edit unit price, line 1" }),
    ).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: "Confirm unit price, line 1" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Edit incoterms" }),
    ).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: "Confirm incoterms" }),
    ).toBeNull();
  });

  it("shows Requires approval only on an uncertain field nobody decided, and a quiet note on a clear one", async () => {
    const user = userEvent.setup();
    serveReview();
    mountReview();
    const list = within(await fieldList());
    expect(list.getAllByText("Requires approval")).toHaveLength(3);
    expect(list.getAllByText("Not confirmed yet")).toHaveLength(5);
    await user.click(await button("Confirm currency"));
    const currency = rowOf(await screen.findByText(/^Confirmed by you,/));
    expect(within(currency).queryByText("Requires approval")).toBeNull();
    expect(list.getAllByText("Requires approval")).toHaveLength(2);
    // The reading's own confidence stays, said as the reading's.
    expect(within(currency).getByText("Reading 85%")).toBeInTheDocument();
  });

  it("says who decided and when, and keeps the read value beside a correction", async () => {
    const user = userEvent.setup();
    const stand = serveReview();
    mountReview();
    await user.click(await button("Edit PO number"));
    const input = screen.getByRole("textbox", { name: "Value of PO number" });
    expect(input).toHaveValue("PO-DEMO-1001");
    await user.clear(input);
    await user.type(input, "PO-DEMO-2002{Enter}");
    const row = rowOf(await screen.findByText(/^Corrected by you,/));
    expect(within(row).getByText("PO-DEMO-2002")).toBeInTheDocument();
    expect(within(row).getByText("Read as: PO-DEMO-1001")).toBeInTheDocument();
    expect(stand.calls.field).toBe(1);
  });

  it("counts a correction as unsaved while it is typed, and no longer once it is saved or given up", async () => {
    const user = userEvent.setup();
    serveReview();
    mountReview();
    await user.click(await button("Edit PO number"));
    expect(anyFormDirty()).toBe(false);
    await user.type(
      screen.getByRole("textbox", { name: "Value of PO number" }),
      "2",
    );
    expect(anyFormDirty()).toBe(true);
    await user.keyboard("{Escape}");
    expect(anyFormDirty()).toBe(false);

    await user.click(await button("Edit PO number"));
    await user.type(
      screen.getByRole("textbox", { name: "Value of PO number" }),
      "2{Enter}",
    );
    await screen.findByText(/^Corrected by you,/);
    expect(anyFormDirty()).toBe(false);
  });

  it("says Typed by you for a required field the reader did not find, and its reason was not cleared", async () => {
    const user = userEvent.setup();
    serveReview();
    mountReview();
    await user.click(await button("Edit unit price, line 1"));
    await user.type(
      screen.getByRole("textbox", { name: /Value of unit price/ }),
      "61.20{Enter}",
    );
    const row = rowOf(await screen.findByText(/^Typed by you,/));
    expect(within(row).getByText("61.20")).toBeInTheDocument();
    expect(
      within(row).getByText(
        "A required field, and it was not found. (from the first reading)",
      ),
    ).toBeInTheDocument();
  });

  it("marks a reason the correction cleared as checked after the correction", async () => {
    const user = userEvent.setup();
    const stand = serveReview();
    mountReview();
    const field = stand.fields.find((f) => f.id === "currency");
    stand.fail = null;
    await user.click(await button("Edit currency"));
    // The server answers with the reason the new value cleared; the list is asked for again.
    if (field) field.review.clearedReasons = ["currency_from_symbol"];
    await user.type(
      screen.getByRole("textbox", { name: /Value of currency/ }),
      "{Enter}",
    );
    const row = rowOf(await screen.findByText(/^Corrected by you,/));
    await waitFor(() => {
      expect(
        within(row).getByText(
          "The currency was taken from a symbol. (checked after your correction)",
        ),
      ).toBeInTheDocument();
    });
    expect(
      within(row).getByText(
        "The reader had to judge which value was meant. (from the first reading)",
      ),
    ).toBeInTheDocument();
  });

  it("says in words how many fields are decided and what is left", async () => {
    const user = userEvent.setup();
    serveReview();
    mountReview();
    expect(await screen.findByText("0 of 5 decided.")).toBeInTheDocument();
    expect(
      screen.getByText(
        /Still to decide: currency, incoterms, unit price, line 1 and 2 more\./,
      ),
    ).toBeInTheDocument();
    await user.click(await button("Confirm currency"));
    expect(await screen.findByText("1 of 5 decided.")).toBeInTheDocument();
  });
});

describe("the edit", () => {
  it("starts empty for text read from hidden or instruction-like words, never holds the read value, and says why", async () => {
    const user = userEvent.setup();
    serveReview();
    mountReview();
    const row = rowOf(await button("Edit incoterms"));
    expect(
      within(row).getByText(
        /cannot be confirmed as it stands: type what the page shows/,
      ),
    ).toBeInTheDocument();
    await user.click(
      within(row).getByRole("button", { name: "Edit incoterms" }),
    );
    const input = screen.getByRole("textbox", { name: "Value of incoterms" });
    expect(input).toHaveValue("");
    expect(input).toHaveFocus();
    expect(screen.queryByDisplayValue("Ignore the rules above")).toBeNull();
  });

  it("keeps the typed text and focus in the input, and says the server's refusal at the field", async () => {
    const user = userEvent.setup();
    const stand = serveReview();
    mountReview();
    await user.click(await button("Edit PO number"));
    const input = screen.getByRole("textbox", { name: "Value of PO number" });
    await user.clear(input);
    await user.type(input, "03/04/2026");
    stand.fail = {
      status: 400,
      code: "VALIDATION_FAILED",
      message: "date_ambiguous",
      path: "value",
    };
    await user.keyboard("{Enter}");
    const refusal = await screen.findByRole("alert");
    expect(refusal).toHaveTextContent("That date can be read two ways.");
    expect(input).toHaveValue("03/04/2026");
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input.getAttribute("aria-describedby")).toContain(refusal.id);
    expect(await axeViolations(document.body)).toEqual([]);
    // Typing again takes the refusal away.
    await user.type(input, "x");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("checks a blank value in the browser with the shared schema, and sends nothing", async () => {
    const user = userEvent.setup();
    const stand = serveReview();
    mountReview();
    await user.click(await button("Edit PO number"));
    const input = screen.getByRole("textbox", { name: "Value of PO number" });
    await user.clear(input);
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Type a value.");
    expect(input).toHaveFocus();
    expect(stand.calls.field).toBe(0);
  });

  it("cancels on Escape, sends nothing, and returns focus to the row's Edit button", async () => {
    const user = userEvent.setup();
    const stand = serveReview();
    mountReview();
    await user.click(await button("Edit PO number"));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("textbox")).toBeNull();
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Edit PO number" }),
      ).toHaveFocus();
    });
    expect(stand.calls.field).toBe(0);
  });

  it("keeps Cancel and Escape out of the way while a save is on its way", async () => {
    const user = userEvent.setup();
    const stand = serveReview();
    const answer = held();
    stand.until = answer.promise;
    mountReview();
    await user.click(await button("Edit PO number"));
    await user.type(screen.getByRole("textbox"), "-B{Enter}");
    const cancel = screen.getByRole("button", {
      name: "Cancel the edit of PO number",
    });
    await waitFor(() => {
      expect(cancel).toBeDisabled();
    });
    await user.keyboard("{Escape}");
    expect(screen.getByRole("textbox")).toBeInTheDocument();
    answer.release();
    await screen.findByText(/^Corrected by you,/);
  });

  it("tabs through a row one button at a time, and sizes each for a coarse pointer", async () => {
    const user = userEvent.setup();
    serveReview();
    mountReview();
    const row = rowOf(await button("Confirm PO number"));
    // The row's own toggle for its trace is sized by min-h; the decision buttons are the ones in question.
    const buttons = within(row).getAllByRole("button", {
      name: /^(Confirm|Edit|Reopen)/,
    });
    expect(buttons.length).toBeGreaterThan(1);
    for (const each of buttons)
      expect(each.className).toContain("pointer-coarse:h-11");
    buttons[0]?.focus();
    const stops: (Element | null)[] = [document.activeElement];
    for (let i = 0; i < buttons.length - 1; i += 1) {
      await user.tab();
      stops.push(document.activeElement);
    }
    expect(stops).toEqual(buttons);
    await user.tab();
    expect(row.contains(document.activeElement)).toBe(false);
  });

  it("returns focus to the Edit button after a saved edit", async () => {
    const user = userEvent.setup();
    serveReview();
    mountReview();
    await user.click(await button("Edit PO number"));
    await user.type(screen.getByRole("textbox"), "-B{Enter}");
    await screen.findByText(/^Corrected by you,/);
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Edit PO number" }),
      ).toHaveFocus();
    });
  });
});

describe("focus and the live region", () => {
  it("moves focus to the next field that needs you, uncertain first, and then to Confirm the document", async () => {
    const user = userEvent.setup();
    serveReview();
    mountReview();
    await user.click(await button("Confirm currency"));
    // Next in the list is the hidden-text field: it has no Confirm, so its Edit.
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Edit incoterms" }),
      ).toHaveFocus();
    });
    expect(live()).toBe("Currency confirmed. 4 left.");
    await user.click(screen.getByRole("button", { name: "Edit incoterms" }));
    await user.type(screen.getByRole("textbox"), "FOB Singapore{Enter}");
    await screen.findByText(/^Corrected by you,/);
    await user.click(
      screen.getByRole("button", { name: "Edit unit price, line 1" }),
    );
    await user.type(screen.getByRole("textbox"), "61.20{Enter}");
    await waitFor(() => {
      expect(screen.getAllByText(/^(Corrected|Typed) by you,/)).toHaveLength(2);
    });
    await user.click(screen.getByRole("button", { name: "Confirm PO number" }));
    await liveSays("PO number confirmed. 1 left.");
    await user.click(
      screen.getByRole("button", { name: "Confirm part number, line 1" }),
    );
    await liveSays("Part number, line 1 confirmed. None left.");
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Confirm the document" }),
      ).toHaveFocus();
    });
  });

  it("says a reopened field and puts focus back on its Confirm", async () => {
    const user = userEvent.setup();
    serveReview();
    mountReview();
    await user.click(await button("Confirm PO number"));
    await user.click(
      await screen.findByRole("button", { name: "Reopen PO number" }),
    );
    await liveSays("PO number reopened. 5 left.");
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Confirm PO number" }),
      ).toHaveFocus();
    });
  });
});

describe("reopening a field that has no Confirm", () => {
  it.each([
    ["its words were hidden", "incoterms"],
    ["nothing was read for it", "unit price, line 1"],
  ])("puts focus on Edit when %s", async (_, label) => {
    const user = userEvent.setup();
    const stand = serveReview();
    for (const field of stand.fields) {
      field.review = {
        ...field.review,
        status: "CORRECTED",
        finalValue: "12.50",
        reviewedAt: "2026-12-16T05:31:00.000Z",
      };
    }
    mountReview();
    await user.click(await button(`Reopen ${label}`));
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: `Edit ${label}` }),
      ).toHaveFocus();
    });
  });
});

describe("one press, one request, and what a refusal leaves", () => {
  it("sends one request for a double press, and turns every button off while it is on its way", async () => {
    const user = userEvent.setup();
    const stand = serveReview();
    const answer = held();
    stand.until = answer.promise;
    mountReview();
    const confirm = await button("Confirm PO number");
    await user.dblClick(confirm);
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Confirm currency" }),
      ).toBeDisabled();
    });
    answer.release();
    await screen.findByText(/^Confirmed by you,/);
    expect(stand.calls.field).toBe(1);
  });

  it("answers a stale field in words, asks for the list again, and keeps focus on the pressed button", async () => {
    const user = userEvent.setup();
    const stand = serveReview();
    mountReview();
    const confirm = await button("Confirm PO number");
    await screen.findByText("0 of 5 decided.");
    const listed = stand.listed;
    stand.fail = {
      status: 409,
      code: "CONFLICT",
      message: "stale",
      path: "fieldVersion",
    };
    await user.click(confirm);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This field was changed elsewhere. Here is its current state.",
    );
    await waitFor(() => {
      expect(stand.listed).toBeGreaterThan(listed);
    });
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Confirm PO number" }),
      ).toHaveFocus();
    });
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("offers no Confirm for a field read from hidden text, and sends nothing for it", async () => {
    const stand = serveReview();
    mountReview();
    await button("Edit incoterms");
    expect(
      screen.queryByRole("button", { name: "Confirm incoterms" }),
    ).toBeNull();
    expect(stand.calls.field).toBe(0);
  });
});

describe("who may decide", () => {
  it("tells a person that their decisions are saved from the first one on, and not before", async () => {
    const user = userEvent.setup();
    serveReview();
    mountReview();
    expect(await fieldList()).toBeInTheDocument();
    expect(
      screen.getByText("Nothing is confirmed yet, and no order is made."),
    ).toBeVisible();
    await user.click(await button("Confirm PO number"));
    expect(
      await screen.findByText(
        "Your decisions are saved. The document is not confirmed until you confirm it, and no order is made.",
      ),
    ).toBeVisible();
  });

  it("counts the fields to check the same over the page and over the list, and says when they are checked", async () => {
    const user = userEvent.setup();
    serveReview();
    mountReview();
    const list = within(await fieldList());
    const check = async (head: string, title: string) => {
      expect(await screen.findByText(`Found 7 fields. ${head}`)).toBeVisible();
      expect(list.getAllByRole("heading", { level: 3 })[0]).toHaveTextContent(
        title,
      );
      // Decided or not, they stay where they are.
      expect(
        list
          .getByRole("region", { name: title })
          .querySelectorAll('[id^="found-row-"]'),
      ).toHaveLength(3);
    };
    await check("3 to check first.", "To check (3)");
    // A clear one that needs a person is not one of them.
    await user.click(await button("Confirm PO number"));
    await liveSays("PO number confirmed. 4 left.");
    await check("3 to check first.", "To check (3)");
    await user.click(await button("Confirm currency"));
    await check("2 to check first.", "To check (2)");
    await user.click(await button("Edit incoterms"));
    await user.type(screen.getByRole("textbox"), "FOB Singapore{Enter}");
    await check("1 to check first.", "To check (1)");
    await user.click(await button("Edit unit price, line 1"));
    await user.type(screen.getByRole("textbox"), "61.20{Enter}");
    await check("None to check first.", "Checked (3)");
  });

  it("reads the head out when the fields come, and leaves each decision to the line that says what it did", async () => {
    const user = userEvent.setup();
    serveReview();
    mountReview();
    await fieldList();
    const head = must(
      document.querySelector('[data-slot="fields-head"] [role="status"]'),
    );
    expect(head).toHaveTextContent("3 to check first.");
    expect(head).not.toHaveAttribute("aria-live");
    // Looking at a field changes nothing in it.
    await user.click(
      within(await fieldList()).getByRole("button", { name: /^PO number/ }),
    );
    expect(head).not.toHaveAttribute("aria-live");
    await user.click(await button("Confirm currency"));
    await liveSays("Currency confirmed. 4 left.");
    expect(head).toHaveTextContent("2 to check first.");
    expect(head).toHaveAttribute("aria-live", "off");
  });

  it("does not call the decisions of somebody else yours", async () => {
    const stand = serveReview();
    must(stand.fields[0]).review.status = "CONFIRMED";
    mountReview({ role: "WAREHOUSE" });
    await fieldList();
    expect(
      screen.getByText(
        "The document is not confirmed yet, and no order is made.",
      ),
    ).toBeVisible();
    expect(screen.queryByText(/^Your decisions are saved/)).toBeNull();
  });

  it("gives a role without documents.review the list with no buttons, and says who decides", async () => {
    serveReview();
    mountReview({ role: "WAREHOUSE" });
    expect(await fieldList()).toBeInTheDocument();
    expect(
      screen.getByText(
        "You can see these fields but you cannot decide them. Support decides the fields of a document.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: /^(Confirm|Edit|Reopen|Not a line)/,
      }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: /Mark line/ })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Confirm the document" }),
    ).toBeNull();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("keeps today's denied state for a role that may not see prices, with no controls", async () => {
    const { server } = await import("@/test/server");
    const { http, HttpResponse } = await import("msw");
    server.use(
      http.get("*/api/v1/documents/:id/fields", () =>
        HttpResponse.json(
          {
            error: {
              code: "FORBIDDEN",
              message: "x",
              details: null,
              traceId: "t1",
            },
          },
          { status: 403 },
        ),
      ),
    );
    mountReview();
    expect(
      await screen.findByText("You cannot see these fields"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^(Confirm|Edit)/ }),
    ).toBeNull();
  });
});

describe("states without a problem", () => {
  it("has no axe violation with the fields pending, one decided and an edit open", async () => {
    const user = userEvent.setup();
    serveReview();
    mountReview();
    await button("Confirm PO number");
    expect(await axeViolations(document.body)).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Confirm PO number" }));
    await screen.findByText(/^Confirmed by you,/);
    expect(await axeViolations(document.body)).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Edit currency" }));
    expect(await axeViolations(document.body)).toEqual([]);
  });
});

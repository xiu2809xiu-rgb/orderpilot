import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { axeViolations } from "@/test/axe";
import { FakeResizeObserver } from "@/test/fakeResizeObserver";
import { serveConfirmed, serveReview, type ReviewStand } from "./reviewHarness";
import {
  button,
  fieldList,
  liveSays,
  loadWords,
  mountReview,
  rowOf,
  screen,
  signIn,
  waitFor,
  within,
} from "./reviewMount";

beforeAll(loadWords);
beforeEach(() => {
  FakeResizeObserver.width = 480;
});
afterEach(() => {
  signIn(null);
});

/** Decides every field that needs a person, the way a person would, with the keyboard. */
async function decideAll(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await button("Confirm currency"));
  await user.click(screen.getByRole("button", { name: "Edit incoterms" }));
  await user.type(screen.getByRole("textbox"), "FOB Singapore{Enter}");
  await screen.findByText(/^Corrected by you,/);
  await user.click(
    screen.getByRole("button", { name: "Edit unit price, line 1" }),
  );
  await user.type(screen.getByRole("textbox"), "61.20{Enter}");
  await screen.findByText(/^Typed by you,/);
  await user.click(screen.getByRole("button", { name: "Confirm PO number" }));
  await user.click(
    screen.getByRole("button", { name: "Confirm part number, line 1" }),
  );
  await waitFor(() => {
    expect(
      screen.getByRole("button", { name: "Confirm the document" }),
    ).toBeEnabled();
  });
}

describe("Confirm the document", () => {
  it("is the one primary button, off with its reason in text that it points to", async () => {
    serveReview();
    mountReview();
    const confirm = await button("Confirm the document");
    expect(confirm).toBeDisabled();
    const why = screen.getByText(
      "5 fields still need your decision before you can confirm the document.",
    );
    expect(confirm.getAttribute("aria-describedby")).toBe(why.id);
    expect(confirm.getAttribute("data-variant")).toBe("default");
    // Every other button of the review is quieter.
    const others = screen
      .getAllByRole("button")
      .filter(
        (b) => b !== confirm && b.getAttribute("data-variant") === "default",
      );
    expect(others).toEqual([]);
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("names a warning that blocks it, before anything is decided", async () => {
    serveReview({ warnings: ["not_a_po", "lines_do_not_add_up"] });
    mountReview();
    const confirm = await button("Confirm the document");
    expect(confirm).toBeDisabled();
    expect(
      screen.getByText(
        "This document cannot be confirmed: This does not look like a purchase order",
      ),
    ).toBeInTheDocument();
    expect(confirm.getAttribute("aria-describedby")).toBe(
      screen.getByText(/^This document cannot be confirmed:/).id,
    );
  });

  it("says under the button what pressing it does, and counts only the lines that are kept", async () => {
    const user = userEvent.setup();
    serveReview();
    mountReview();
    await decideAll(user);
    expect(
      screen.getByText(
        "The 3 fields that read clearly will be confirmed as read.",
      ),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "Mark line 2 as not a line" }),
    );
    expect(
      await screen.findByText(
        "The 1 field that reads clearly will be confirmed as read.",
      ),
    ).toBeInTheDocument();
  });

  it("confirms, shows the confirmed view with its heading focused, and its fields read only", async () => {
    const user = userEvent.setup();
    const stand = serveReview();
    mountReview();
    await decideAll(user);
    await user.click(
      screen.getByRole("button", { name: "Confirm the document" }),
    );
    const heading = await screen.findByRole("heading", {
      name: "Confirmed by you",
    });
    await waitFor(() => {
      expect(heading).toHaveFocus();
    });
    expect(stand.status).toBe("CONFIRMED");
    expect(
      screen.getByText("No order has been made from it yet."),
    ).toBeInTheDocument();
    expect(screen.getByText("16 Dec 2026, 1:31 pm")).toBeInTheDocument();
    await liveSays("The document is confirmed.");
    // The fields read clearly were confirmed as read, with their final values and no buttons.
    const list = within(await fieldList());
    await waitFor(() => {
      expect(list.queryAllByText("Not confirmed yet")).toHaveLength(0);
    });
    expect(
      list.queryByRole("button", { name: /^(Confirm|Edit|Reopen|Mark line)/ }),
    ).toBeNull();
    expect(screen.getByRole("button", { name: "Reopen" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Confirm the document" }),
    ).toBeNull();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("reopens without asking, goes back to the review, and keeps the decisions", async () => {
    const user = userEvent.setup();
    const stand = serveReview();
    mountReview();
    await decideAll(user);
    await user.click(
      screen.getByRole("button", { name: "Confirm the document" }),
    );
    await user.click(await screen.findByRole("button", { name: "Reopen" }));
    await screen.findByRole("button", { name: "Edit PO number" });
    expect(stand.calls.reopen).toBe(1);
    expect(stand.status).toBe("NEEDS_REVIEW");
    expect(
      screen.queryByRole("heading", { name: "Confirmed by you" }),
    ).toBeNull();
    expect(screen.getAllByText(/^Confirmed by you,/).length).toBeGreaterThan(0);
    await liveSays("The document is open for review again.");
    // Reopen is gone with the confirmed view, so focus goes to what needs the person next.
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Confirm the document" }),
      ).toHaveFocus();
    });
  });

  it("lists the fields a refusal says are left, and the missing line, in words", async () => {
    const user = userEvent.setup();
    const stand = serveReview();
    mountReview();
    await decideAll(user);
    stand.fail = {
      status: 409,
      code: "CONFLICT",
      message: "fields_left",
      paths: ["lines.unitPrice[0]", "lines"],
    };
    await user.click(
      screen.getByRole("button", { name: "Confirm the document" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Some fields still need a decision: unit price, line 1; keep at least one item line.",
    );
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Confirm the document" }),
      ).toHaveFocus();
    });
  });

  it("says a stale document and asks for the list again", async () => {
    const user = userEvent.setup();
    const stand = serveReview();
    mountReview();
    await decideAll(user);
    const listed = stand.listed;
    stand.fail = {
      status: 409,
      code: "CONFLICT",
      message: "stale",
      path: "documentVersion",
    };
    await user.click(
      screen.getByRole("button", { name: "Confirm the document" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This document was changed elsewhere. Here is its current state.",
    );
    await waitFor(() => {
      expect(stand.listed).toBeGreaterThan(listed);
    });
  });

  it("words a fault with no code as the app's error with its trace id", async () => {
    const user = userEvent.setup();
    const stand = serveReview();
    mountReview();
    await decideAll(user);
    stand.fail = { status: 500, code: "INTERNAL_ERROR" };
    await user.click(
      screen.getByRole("button", { name: "Confirm the document" }),
    );
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("That was not saved.");
    expect(alert).toHaveTextContent("trace-review-1");
  });
});

describe("a line that is not a line", () => {
  it("dims it with its words, takes the buttons from its fields, and moves focus to Restore and back", async () => {
    const user = userEvent.setup();
    serveReview();
    mountReview();
    const drop = await button("Mark line 2 as not a line");
    expect(
      screen.getByText("Adding a line the reader missed is not possible yet."),
    ).toBeInTheDocument();
    await user.click(drop);
    const restore = await screen.findByRole("button", {
      name: "Restore line 2",
    });
    await waitFor(() => {
      expect(restore).toHaveFocus();
    });
    expect(screen.getByText("Line 2: CD-200 (Not a line)")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Confirm part number, line 2" }),
    ).toBeNull();
    const row = rowOf(screen.getByText("CD-200", { selector: "span" }));
    expect(row).toHaveClass("opacity-60");
    expect(
      within(row).getByText(
        "This line is marked as not a line. Restore it to decide its fields.",
      ),
    ).toBeInTheDocument();
    await liveSays("Line 2 marked as not a line. 5 left.");
    expect(await axeViolations(document.body)).toEqual([]);
    await user.click(restore);
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Mark line 2 as not a line" }),
      ).toHaveFocus();
    });
    expect(
      screen.getByRole("button", { name: "Confirm part number, line 2" }),
    ).toBeEnabled();
  });

  it("says a stale line decision in words", async () => {
    const user = userEvent.setup();
    const stand: ReviewStand = serveReview();
    mountReview();
    const drop = await button("Mark line 1 as not a line");
    stand.fail = {
      status: 409,
      code: "CONFLICT",
      message: "stale",
      path: "documentVersion",
    };
    await user.click(drop);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This document was changed elsewhere. Here is its current state.",
    );
  });
});

describe("a confirmed document, opened again", () => {
  it("shows who, when, the final values and Reopen after a reload, without taking focus", async () => {
    const stand = serveConfirmed();
    mountReview({ status: "CONFIRMED" });
    const heading = await screen.findByRole("heading", {
      name: "Confirmed by you",
    });
    expect(heading).not.toHaveFocus();
    expect(document.body).toHaveFocus();
    expect(screen.getByText("16 Dec 2026, 1:31 pm")).toBeInTheDocument();
    expect(
      screen.getByText("No order has been made from it yet."),
    ).toBeInTheDocument();
    const list = within(await fieldList());
    expect(await list.findByText("AB-100")).toBeInTheDocument();
    expect(list.queryByRole("button", { name: /^(Confirm|Edit)/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Reopen" })).toBeInTheDocument();
    expect(stand.calls.confirm).toBe(0);
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("says in the words of the server's code when the same file was sent again meanwhile", async () => {
    const user = userEvent.setup();
    const stand = serveConfirmed();
    mountReview({ status: "CONFIRMED" });
    await screen.findByRole("heading", { name: "Confirmed by you" });
    stand.fail = { status: 409, code: "CONFLICT", message: "already_stored" };
    await user.click(await screen.findByRole("button", { name: "Reopen" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The same file is already being read as another document, so this one cannot be reopened.",
    );
  });

  it("gives a role that may not decide the confirmed view with no Reopen", async () => {
    serveConfirmed();
    mountReview({ status: "CONFIRMED", role: "WAREHOUSE" });
    expect(
      await screen.findByText("No order has been made from it yet."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reopen" })).toBeNull();
  });
});

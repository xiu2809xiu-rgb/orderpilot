import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FakeResizeObserver } from "@/test/fakeResizeObserver";
import { held } from "@/test/held";
import { watchProgress } from "@/test/watchProgress";
import { serveConfirmed, serveReview } from "./reviewHarness";
import {
  button,
  loadWords,
  mountReview,
  screen,
  signIn,
  waitFor,
} from "./reviewMount";
import { CONFIRM_DOCUMENT_ID, REOPEN_DOCUMENT_ID } from "./reviewState";

beforeAll(loadWords);
beforeEach(() => {
  FakeResizeObserver.width = 480;
});
afterEach(() => {
  signIn(null);
});

/** The buttons of the review that decide something. */
const deciding = () =>
  screen.getAllByRole("button", {
    name: /^(Confirm|Edit|Save|Cancel the edit|Reopen|Mark line|Restore line)/,
  });

/** The pressed button shows a ring and keeps the keyboard; every other one is off. */
async function expectRingOn(pressed: HTMLElement) {
  await waitFor(() => {
    expect(pressed).toHaveAttribute("data-progress", "working");
  });
  const others = deciding().filter((one) => one !== pressed);
  expect(others).not.toHaveLength(0);
  for (const other of others) {
    expect(other).toBeDisabled();
    expect(other).not.toHaveAttribute("data-progress");
  }
}

describe("a decision that is on its way", () => {
  it("shows the ring on the pressed Confirm alone until its row shows the answer, then the next button has the keyboard", async () => {
    const user = userEvent.setup();
    const answer = held();
    serveReview().until = answer.promise;
    mountReview();
    const confirm = await button("Confirm PO number");
    const seen = watchProgress(`#${confirm.id}`);
    await user.click(confirm);
    await expectRingOn(confirm);
    expect(confirm).toHaveFocus();

    answer.release();
    await screen.findByText(/^Confirmed by you,/);
    const next = await button("Confirm part number, line 1");
    await waitFor(() => {
      expect(next).toHaveFocus();
    });
    expect(next).toBeEnabled();
    // Never at rest again in between: that would look as if nothing had come of it.
    expect(seen).toEqual(["at rest", "working", "gone"]);
  });

  it("shows it on Save while a typed value is on its way, and the keyboard stays in the field", async () => {
    const user = userEvent.setup();
    const answer = held();
    serveReview().until = answer.promise;
    mountReview();
    await user.click(await button("Edit PO number"));
    const input = screen.getByRole("textbox", { name: "Value of PO number" });
    await user.type(input, "2{Enter}");
    await expectRingOn(screen.getByRole("button", { name: "Save PO number" }));
    expect(input).toHaveFocus();
    answer.release();
    expect(await screen.findByText(/^Corrected by you,/)).toBeVisible();
  });

  it("shows it on the button of the line that is taken out, and on the one that puts it back", async () => {
    const user = userEvent.setup();
    const stand = serveReview();
    const out = held();
    stand.until = out.promise;
    mountReview();
    const drop = await button("Mark line 2 as not a line");
    const seen = watchProgress(`#${drop.id}`);
    await user.click(drop);
    await expectRingOn(drop);
    out.release();

    const restore = await button("Restore line 2");
    await waitFor(() => {
      expect(restore).toHaveFocus();
    });
    expect(seen).toEqual(["at rest", "working", "gone"]);
    const back = held();
    stand.until = back.promise;
    await user.click(restore);
    await expectRingOn(restore);
    back.release();
    expect(await button("Mark line 2 as not a line")).toBeVisible();
  });

  it("goes back to rest with the keyboard on it when the server refuses", async () => {
    const user = userEvent.setup();
    const stand = serveReview();
    const answer = held();
    stand.until = answer.promise;
    stand.fail = { status: 500, code: "INTERNAL_ERROR" };
    mountReview();
    const confirm = await button("Confirm PO number");
    const seen = watchProgress(`#${confirm.id}`);
    await user.click(confirm);
    await expectRingOn(confirm);
    answer.release();
    expect(await screen.findByText("trace-review-1")).toBeVisible();
    await waitFor(() => {
      expect(confirm).toBeEnabled();
      expect(confirm).toHaveFocus();
    });
    expect(seen).toEqual(["at rest", "working", "at rest"]);
  });
});

describe("the document itself", () => {
  it("shows the ring on Reopen once that is pressed, and none on Confirm the document that takes its place", async () => {
    const user = userEvent.setup();
    serveConfirmed();
    mountReview({ status: "CONFIRMED" });
    const reopen = await button("Reopen");
    expect(reopen.id).toBe(REOPEN_DOCUMENT_ID);
    const seen = watchProgress(`#${REOPEN_DOCUMENT_ID}`);
    const confirming = watchProgress(`#${CONFIRM_DOCUMENT_ID}`);
    await user.click(reopen);
    expect(await button("Confirm the document")).toBeVisible();
    await waitFor(() => {
      expect(seen).toEqual(["at rest", "working", "gone"]);
    });
    expect(confirming).toEqual(["gone", "at rest"]);
  });

  it("shows it on Confirm the document until the page is the confirmed one, and none on Reopen then", async () => {
    const user = userEvent.setup();
    const stand = serveConfirmed();
    mountReview({ status: "CONFIRMED" });
    await user.click(await button("Reopen"));
    const confirm = await button("Confirm the document");
    await waitFor(() => {
      expect(confirm).toBeEnabled();
    });
    const answer = held();
    stand.until = answer.promise;
    const seen = watchProgress(`#${CONFIRM_DOCUMENT_ID}`);
    const reopening = watchProgress(`#${REOPEN_DOCUMENT_ID}`);
    await user.click(confirm);
    await expectRingOn(confirm);
    answer.release();
    expect(await button("Reopen")).toBeVisible();
    expect(seen).toEqual(["at rest", "working", "gone"]);
    expect(reopening).toEqual(["gone", "at rest"]);
  });

  it("makes Confirm the document wait, with no ring on it, while a field is opened again", async () => {
    const user = userEvent.setup();
    const stand = serveConfirmed();
    mountReview({ status: "CONFIRMED" });
    await user.click(await button("Reopen"));
    const confirm = await button("Confirm the document");
    await waitFor(() => {
      expect(confirm).toBeEnabled();
    });
    const answer = held();
    stand.until = answer.promise;
    const reopen = await button("Reopen PO number");
    await user.click(reopen);
    await expectRingOn(reopen);
    expect(confirm).toBeDisabled();
    answer.release();
    expect(await button("Confirm PO number")).toBeVisible();
  });
});

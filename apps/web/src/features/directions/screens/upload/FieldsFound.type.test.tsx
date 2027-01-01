import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FakeResizeObserver } from "@/test/fakeResizeObserver";
import { server } from "@/test/server";
import { serveReview } from "./reviewHarness";
import {
  button,
  liveSays,
  loadWords,
  mountReview,
  screen,
  signIn,
  waitFor,
} from "./reviewMount";
import { classification } from "./typeHarness";
import { STORED_ID } from "./uploadHarness";

beforeAll(loadWords);
beforeEach(() => {
  FakeResizeObserver.width = 480;
});
afterEach(() => {
  signIn(null);
});

const PO = { type: "CUSTOMER_PO" } as const;
const DECIDED = {
  type: "CUSTOMER_PO",
  decidedAt: "2026-12-22T05:00:00.000Z",
  decidedById: "00000000-0000-4000-8000-000000000004",
} as const;

/** Decides every field that needs a person, the way the confirm tests do. */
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
}

describe("the type of a PO on its review page", () => {
  it("shows the type card above the fields, and counts an undecided type as one thing left", async () => {
    serveReview({ classification: classification(PO) });
    mountReview();
    const heading = await screen.findByRole("heading", {
      name: "Document type",
    });
    const fields = await screen.findByRole("group", { name: "Fields found" });
    expect(
      heading.compareDocumentPosition(fields) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByText("Customer PO")).toBeVisible();
    expect(screen.getByText("0 of 6 decided.")).toBeVisible();
    expect(screen.getByText(/the document type/)).toBeVisible();
  });

  it("does not say that nothing is confirmed once the type is", async () => {
    const NOTHING = "Nothing is confirmed yet, and no order is made.";
    const undecided = serveReview({ classification: classification(PO) });
    const view = mountReview();
    await screen.findByRole("group", { name: "Fields found" });
    expect(screen.getByText(NOTHING)).toBeVisible();
    view.unmount();

    undecided.classification = classification({ ...PO, decision: DECIDED });
    mountReview();
    await screen.findByRole("group", { name: "Fields found" });
    expect(screen.queryByText(NOTHING)).toBeNull();
    expect(
      screen.getByText(
        "Your decisions are saved. The document is not confirmed until you confirm it, and no order is made.",
      ),
    ).toBeVisible();
  });

  it("keeps Confirm the document off with the type as its reason, though every field is decided", async () => {
    const user = userEvent.setup();
    serveReview({ classification: classification(PO) });
    mountReview();
    await decideAll(user);
    const confirm = screen.getByRole("button", {
      name: "Confirm the document",
    });
    expect(confirm).toBeDisabled();
    expect(confirm.getAttribute("aria-describedby")).toBe(
      screen.getByText("Decide the document's type first.").id,
    );
  });

  it("turns Confirm the document on once Confirm type is pressed, with the version the page holds", async () => {
    const user = userEvent.setup();
    const stand = serveReview({ classification: classification(PO) });
    const bodies: unknown[] = [];
    server.use(
      http.put("*/api/v1/documents/:id/type", async ({ request }) => {
        bodies.push(await request.json());
        stand.version += 1;
        stand.classification = classification({
          ...PO,
          decision: DECIDED,
        });
        return HttpResponse.json({
          data: {
            documentId: STORED_ID,
            status: "NEEDS_REVIEW",
            documentVersion: stand.version,
            classification: stand.classification,
            fieldsStarted: false,
          },
        });
      }),
    );
    mountReview();
    await decideAll(user);
    expect(screen.getByText("5 of 6 decided.")).toBeVisible();
    const held = stand.version;
    await user.click(screen.getByRole("button", { name: "Confirm type" }));
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Confirm the document" }),
      ).toBeEnabled();
    });
    // The decided type counts as decided: the total does not shrink.
    expect(screen.getByText("6 of 6 decided.")).toBeVisible();
    expect(bodies).toEqual([{ action: "confirm", documentVersion: held }]);
    expect(screen.getAllByText(/^Confirmed by you, /).length).toBeGreaterThan(
      0,
    );
  });

  it("moves focus to the card when the server says the type is left", async () => {
    const user = userEvent.setup();
    const stand = serveReview({ classification: classification(PO) });
    mountReview();
    await decideAll(user);
    // The page thinks the type is decided, the server does not: it is refused.
    stand.classification = classification({ ...PO, decision: DECIDED });
    await screen.findByRole("heading", { name: "Document type" });
    stand.fail = {
      status: 409,
      code: "CONFLICT",
      message: "type_left",
    };
    // Only a page that thinks the type is decided can press it: decide it by the same stand-in.
    server.use(
      http.put("*/api/v1/documents/:id/type", () =>
        HttpResponse.json({
          data: {
            documentId: STORED_ID,
            status: "NEEDS_REVIEW",
            documentVersion: stand.version,
            classification: classification({ ...PO, decision: DECIDED }),
            fieldsStarted: false,
          },
        }),
      ),
    );
    await user.click(screen.getByRole("button", { name: "Confirm type" }));
    await user.click(
      await screen.findByRole("button", { name: "Confirm the document" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Decide the document's type before you confirm the document.",
    );
    await waitFor(() => {
      expect(document.getElementById("document-type-card")).toHaveFocus();
    });
  });

  it("keeps a decided Customer PO that the reader said is not a PO blocked, with the line on the card", async () => {
    serveReview({
      warnings: ["not_a_po"],
      classification: classification({ ...PO, decision: DECIDED }),
    });
    mountReview();
    await screen.findByRole("heading", { name: "Document type" });
    expect(
      screen.getByText(
        "The fields reader says this does not look like a purchase order.",
      ),
    ).toBeVisible();
    expect(
      await screen.findByRole("button", { name: "Confirm the document" }),
    ).toBeDisabled();
    expect(
      screen.getByText(
        "This document cannot be confirmed: This does not look like a purchase order",
      ),
    ).toBeVisible();
    await liveSays("");
  });
});

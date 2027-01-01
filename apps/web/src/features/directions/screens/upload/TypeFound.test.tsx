import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { axeViolations } from "@/test/axe";
import { choose } from "@/test/choose";
import { FakeResizeObserver } from "@/test/fakeResizeObserver";
import { held } from "@/test/held";
import { lateNews } from "@/test/lateNews";
import { watchProgress } from "@/test/watchProgress";
import { signIn } from "./reviewMount";
import { CONFIRM_DOCUMENT_ID, REOPEN_DOCUMENT_ID } from "./reviewState";
import { classification, serveType } from "./typeHarness";
import {
  reduceMotion,
  servePages,
  signInAsSupport,
  STORED_ID,
  upload,
} from "./uploadHarness";

beforeAll(async () => {
  await i18n.loadNamespaces(["directions", "directions-intake", "common"]);
});
beforeEach(() => {
  reduceMotion();
  FakeResizeObserver.width = 480;
  signInAsSupport();
});
afterEach(() => {
  signIn(null);
});

const ADDRESS = `/upload?document=${STORED_ID}`;
const confirmDocument = () =>
  screen.findByRole("button", { name: "Confirm the document" });

describe("a document with a type and no fields to show", () => {
  it("says a PI is read once its type is decided, and keeps Confirm the document off until then", async () => {
    serveType();
    upload(undefined, ADDRESS);
    expect(await screen.findByText("Proforma invoice")).toBeVisible();
    expect(
      screen.getByText(
        "OrderPilot reads its fields once you decide it is a proforma invoice.",
      ),
    ).toBeVisible();
    expect(screen.queryByRole("group", { name: "Fields found" })).toBeNull();
    const confirm = await confirmDocument();
    expect(confirm).toBeDisabled();
    expect(confirm.getAttribute("aria-describedby")).toBe(
      screen.getByText("Decide the document's type first.").id,
    );
    expect(confirm.getAttribute("data-variant")).toBe("default");
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("shows where on its page the type was read", async () => {
    const user = userEvent.setup();
    serveType({
      classification: classification({ page: 2, segmentIds: ["s2"] }),
    });
    servePages([
      { segments: [{ box: [0.1, 0.1, 0.3, 0.03] }] },
      { segments: [{ box: [0.1, 0.3, 0.3, 0.03] }] },
    ]);
    upload(undefined, ADDRESS);
    expect(await screen.findByText("Page 1 of 2")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Show on page" }));
    expect(await screen.findByText("Page 2 of 2")).toBeVisible();
    expect(
      await screen.findByRole("img", {
        name: "The line you chose, on the page",
      }),
    ).toHaveAttribute("data-selected", "true");
  });

  it("shows the sheets of a spreadsheet and no page, so there is nothing to turn to", async () => {
    serveType({
      name: "list.xlsx",
      classification: classification({ type: "PACKING_LIST" }),
    });
    servePages([
      { widthPt: 1, heightPt: 1, segments: [{ box: [0, 0, 1, 1] }] },
    ]);
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText("Sheet 1: 1 cell, in 1 row and 1 column"),
    ).toBeVisible();
    expect(screen.getByText("Packing list")).toBeVisible();
    expect(
      screen.getByText("Read 1 sheet and 12 cells with text"),
    ).toBeVisible();
    expect(screen.queryByRole("region", { name: /^The pages of/u })).toBeNull();
    expect(screen.queryByRole("button", { name: "Show on page" })).toBeNull();
  });

  it("asks a person to change the type of a document of no known type, and promises no fields for it", async () => {
    serveType({ classification: classification({ type: "OTHER" }) });
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText(
        "OrderPilot reads the fields of a customer PO, a proforma invoice, an invoice, and a packing list. If you know what this document is, change its type.",
      ),
    ).toBeVisible();
    expect(screen.queryByText(/does not read the fields/)).toBeNull();
  });

  it("confirms the type with the version it holds, then the document, and shows it read only with Reopen", async () => {
    const user = userEvent.setup();
    const stand = serveType({
      classification: classification({ type: "AWB" }),
    });
    upload(undefined, ADDRESS);
    await user.click(
      await screen.findByRole("button", { name: "Confirm type" }),
    );
    expect(await screen.findByText(/^Confirmed by you, /)).toBeVisible();
    expect(stand.bodies).toEqual([{ action: "confirm", documentVersion: 1 }]);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Change type" })).toHaveFocus();
    });
    await user.click(await confirmDocument());
    await screen.findByRole("heading", { name: "Confirmed" });
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Confirmed" })).toHaveFocus();
    });
    expect(stand.status).toBe("CONFIRMED");
    expect(screen.getByRole("button", { name: "Reopen" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Change type" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Confirm the document" }),
    ).toBeNull();
  });

  it("shows the ring on Confirm the document, and none on the Reopen that comes with the answer", async () => {
    const user = userEvent.setup();
    serveType({ classification: classification({ type: "AWB" }) });
    upload(undefined, ADDRESS);
    await user.click(
      await screen.findByRole("button", { name: "Confirm type" }),
    );
    await waitFor(async () => {
      expect(await confirmDocument()).toBeEnabled();
    });
    const confirming = watchProgress(`#${CONFIRM_DOCUMENT_ID}`);
    const reopening = watchProgress(`#${REOPEN_DOCUMENT_ID}`);
    lateNews();
    await user.click(await confirmDocument());
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Confirmed" })).toHaveFocus();
    });
    expect(screen.getByRole("button", { name: "Reopen" })).toBeEnabled();
    expect(confirming).toEqual(["at rest", "working", "gone"]);
    expect(reopening).toEqual(["gone", "at rest"]);
  });

  it("lets a reopened document be confirmed only once the reopening has ended", async () => {
    const stand = serveType({
      classification: classification({
        type: "AWB",
        decision: {
          type: "AWB",
          decidedAt: "2026-12-22T05:00:00.000Z",
          decidedById: "00000000-0000-4000-8000-000000000004",
        },
      }),
      status: "CONFIRMED",
    });
    upload(undefined, ADDRESS);
    const reopen = await screen.findByRole("button", { name: "Reopen" });
    const reading = held();
    stand.holdRead = reading.promise;
    await userEvent.click(reopen);
    const confirm = await confirmDocument();
    expect(confirm).toBeDisabled();
    expect(confirm).not.toHaveAttribute("data-progress");
    reading.release();
    await waitFor(() => {
      expect(confirm).toBeEnabled();
    });
  });

  it("changes the type to another one, and says both the new type and what the AI read", async () => {
    const user = userEvent.setup();
    const stand = serveType();
    upload(undefined, ADDRESS);
    await user.click(
      await screen.findByRole("button", { name: "Change type" }),
    );
    await choose(
      user,
      screen.getByLabelText("Type of the document"),
      "Air waybill (AWB)",
    );
    await user.click(screen.getByRole("button", { name: "Save type" }));
    expect(
      await screen.findByText(
        /^Changed to Air waybill \(AWB\) by you, .*The AI read Proforma invoice with 92% confidence\.$/,
      ),
    ).toBeVisible();
    expect(stand.bodies).toEqual([
      { action: "change", type: "AWB", documentVersion: 1 },
    ]);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Change type" })).toHaveFocus();
    });
  });

  it("shows the note of a PO draft that did not go on, and follows the reading once Customer PO is chosen", async () => {
    const user = userEvent.setup();
    const stand = serveType({
      classification: classification({
        type: "CUSTOMER_PO",
        uncertain: true,
        confidence: 0.5,
        reasons: ["cited_words_not_a_title"],
      }),
    });
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText(
        "OrderPilot reads its fields once you decide it is a customer PO.",
      ),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Confirm type" }));
    await waitFor(() => {
      expect(stand.status).toBe("EXTRACTING");
    });
    // EXTRACTING is a working status: the page asks again, and shows the steps.
    await waitFor(() => {
      expect(stand.calls.read).toBeGreaterThan(1);
    });
  });

  it("shows the note of a packing list draft, and follows the reading once Confirm type is pressed", async () => {
    const user = userEvent.setup();
    const stand = serveType({
      classification: classification({ type: "PACKING_LIST" }),
    });
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText(
        "OrderPilot reads its fields once you decide it is a packing list.",
      ),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Confirm type" }));
    await waitFor(() => {
      expect(stand.status).toBe("EXTRACTING");
    });
  });

  it("says a decided packing list whose fields were read as a customer PO cannot be confirmed as one", async () => {
    serveType({
      classification: classification({
        type: "PACKING_LIST",
        decision: {
          type: "PACKING_LIST",
          decidedAt: "2026-12-22T05:00:00.000Z",
          decidedById: "00000000-0000-4000-8000-000000000004",
        },
      }),
      fieldsRead: true,
      readAs: "CUSTOMER_PO",
    });
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText(
        "Its fields were read as a customer PO, so it cannot be confirmed as a packing list. If it is a customer PO, change its type back. OrderPilot cannot read it again as another type yet.",
      ),
    ).toBeVisible();
    expect(await confirmDocument()).toBeDisabled();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("says a decided customer PO whose fields were read as another type cannot be confirmed, and why the button waits (S5)", async () => {
    serveType({
      classification: classification({
        type: "CUSTOMER_PO",
        decision: {
          type: "CUSTOMER_PO",
          decidedAt: "2026-12-22T05:00:00.000Z",
          decidedById: "00000000-0000-4000-8000-000000000004",
        },
      }),
      fieldsRead: true,
      readAs: "PROFORMA_INVOICE",
    });
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText(
        "Its fields were read as a proforma invoice, so it cannot be confirmed as a customer PO. If it is a proforma invoice, change its type back. OrderPilot cannot read it again as another type yet.",
      ),
    ).toBeVisible();
    const confirm = await confirmDocument();
    expect(confirm).toBeDisabled();
    expect(confirm.getAttribute("aria-describedby")).toBe(
      screen.getByText(
        "The fields of this document were not read as this type.",
      ).id,
    );
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("says a decided customer PO with no fields stored has none, and how to have them read", async () => {
    serveType({
      classification: classification({
        type: "OTHER",
        decision: {
          type: "CUSTOMER_PO",
          decidedAt: "2026-12-22T05:00:00.000Z",
          decidedById: "00000000-0000-4000-8000-000000000004",
        },
      }),
    });
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText(
        "Its fields have not been read. Change its type to another type and back, and OrderPilot reads them.",
      ),
    ).toBeVisible();
    expect(await confirmDocument()).toBeDisabled();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("says a confirmed customer PO with no fields was confirmed before they were read, read only", async () => {
    serveType({
      status: "CONFIRMED",
      classification: classification({
        type: "CUSTOMER_PO",
        decision: {
          type: "CUSTOMER_PO",
          decidedAt: "2026-12-22T05:00:00.000Z",
          decidedById: "00000000-0000-4000-8000-000000000004",
        },
      }),
    });
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText(
        "It was confirmed before OrderPilot read the fields of a customer PO, so it has none.",
      ),
    ).toBeVisible();
    // Nobody is asked who confirmed it and when, so no line waits for that.
    const message = screen
      .getByRole("heading", { name: "Confirmed" })
      .closest('[data-slot="alert"]');
    expect(message?.querySelector('[data-slot="skeleton"]')).toBeNull();
    expect(screen.getByRole("button", { name: "Reopen" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Change type" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Confirm the document" }),
    ).toBeNull();
  });

  it("refuses to confirm a type that must be chosen, in words, with no request sent", async () => {
    serveType({
      classification: classification({
        mustBeChosen: true,
        uncertain: true,
        confidence: 0.4,
        reasons: ["instruction_text"],
      }),
    });
    upload(undefined, ADDRESS);
    expect(await screen.findByLabelText("Type of the document")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Confirm type" })).toBeNull();
  });

  it("words a refusal of the decision with the code, never the server's text, and offers Reload when stale", async () => {
    const user = userEvent.setup();
    const stand = serveType();
    stand.fail = { status: 409, code: "CONFLICT", message: "stale" };
    upload(undefined, ADDRESS);
    await user.click(
      await screen.findByRole("button", { name: "Confirm type" }),
    );
    expect(
      await screen.findByText(
        "This document was changed elsewhere. Here is its current state.",
      ),
    ).toBeVisible();
    expect(screen.queryByText("server words")).toBeNull();
    expect(screen.getByRole("button", { name: "Reload" })).toBeVisible();
  });

  it("gives another fault its trace id and the app's usual words", async () => {
    const user = userEvent.setup();
    const stand = serveType();
    stand.fail = { status: 500, code: "INTERNAL_ERROR" };
    upload(undefined, ADDRESS);
    await user.click(
      await screen.findByRole("button", { name: "Confirm type" }),
    );
    expect(
      await screen.findByText("That was not saved.", { exact: false }),
    ).toBeVisible();
    expect(screen.getByText("trace-type-1")).toBeVisible();
  });
});

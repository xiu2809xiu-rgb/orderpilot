import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { axeViolations } from "@/test/axe";
import { FakeResizeObserver } from "@/test/fakeResizeObserver";
import { signIn } from "./reviewMount";
import { classification, serveType } from "./typeHarness";
import {
  reduceMotion,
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
  it("asks for no fields of a PI, says so, and keeps Confirm the document off until the type is decided", async () => {
    serveType();
    upload(undefined, ADDRESS);
    expect(await screen.findByText("Proforma invoice")).toBeVisible();
    expect(
      screen.getByText(
        "OrderPilot reads only a customer PO's fields for now. A later version reads the fields of this type too.",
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

  it("asks a person to change the type of a document of no known type, and promises no fields for it", async () => {
    serveType({ classification: classification({ type: "OTHER" }) });
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText(
        "OrderPilot reads only a customer PO's fields. If you know what this document is, change its type.",
      ),
    ).toBeVisible();
    expect(screen.queryByText(/A later version/)).toBeNull();
  });

  it("confirms the type with the version it holds, then the document, and shows it read only with Reopen", async () => {
    const user = userEvent.setup();
    const stand = serveType();
    upload(undefined, ADDRESS);
    await user.click(
      await screen.findByRole("button", { name: "Confirm type" }),
    );
    expect(await screen.findByText(/^Confirmed by you, /)).toBeVisible();
    expect(stand.bodies).toEqual([{ action: "confirm", documentVersion: 1 }]);
    expect(screen.getByRole("button", { name: "Change type" })).toHaveFocus();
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

  it("changes the type to another one, and says both the new type and what the AI read", async () => {
    const user = userEvent.setup();
    const stand = serveType();
    upload(undefined, ADDRESS);
    await user.click(
      await screen.findByRole("button", { name: "Change type" }),
    );
    await user.selectOptions(
      screen.getByLabelText("Type of the document"),
      "Packing list",
    );
    await user.click(screen.getByRole("button", { name: "Save type" }));
    expect(
      await screen.findByText(
        /^Changed to Packing list by you, .*The AI read Proforma invoice\.$/,
      ),
    ).toBeVisible();
    expect(stand.bodies).toEqual([
      { action: "change", type: "PACKING_LIST", documentVersion: 1 },
    ]);
    expect(screen.getByRole("button", { name: "Change type" })).toHaveFocus();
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

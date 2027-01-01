import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { axeViolations } from "@/test/axe";
import { choose } from "@/test/choose";
import { FakeResizeObserver } from "@/test/fakeResizeObserver";
import { must } from "@/test/must";
import { server } from "@/test/server";
import {
  decidedVendor,
  ownPaper,
  payeeDetail,
  payeeView,
  servePayee,
  serveVendors,
} from "./payeeHarness";
import { REVIEW_FIELDS, serveReview, type ReviewStand } from "./reviewHarness";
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
import type { Payee } from "./payeeState";
import { STORED_ID } from "./uploadHarness";

beforeAll(loadWords);
beforeEach(() => {
  FakeResizeObserver.width = 480;
});
afterEach(() => {
  signIn(null);
});

const DECIDED = {
  decidedAt: "2026-12-27T03:00:00.000Z",
  decidedById: "00000000-0000-4000-8000-000000000004",
} as const;
const PI = classification({
  decision: { type: "PROFORMA_INVOICE", ...DECIDED },
});

/** Three clear fields: the PO number has to be confirmed, the customer and the part number may stand as read. */
const FIELDS = REVIEW_FIELDS.filter(({ id }) =>
  ["poNumber", "customerName", "lines.partNumber[1]"].includes(id),
);

/** A proforma invoice under review, with one version kept for the document by both stand-ins. */
function serveInvoice(payee: Payee, over: Partial<ReviewStand> = {}) {
  const review = serveReview({ fields: FIELDS, classification: PI });
  Object.assign(review, over);
  const stand = servePayee(payee);
  stand.version = {
    get: () => review.version,
    set: (version) => {
      review.version = version;
    },
  };
  serveVendors();
  return { review, stand };
}

const confirmDocument = () =>
  screen.getByRole("button", { name: "Confirm the document" });
const card = () => document.getElementById("document-payee-card");

describe("who gets paid, on the review page", () => {
  it("is asked of a proforma invoice, between its type and its fields", async () => {
    const { stand } = serveInvoice(payeeView());
    mountReview({ fieldsReadAs: "PROFORMA_INVOICE" });
    const heading = await screen.findByRole("heading", {
      name: "Who gets paid",
    });
    const follows = (before: Node, after: Node) =>
      Boolean(
        before.compareDocumentPosition(after) &
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
    const type = screen.getByRole("heading", { name: "Document type" });
    const fields = await screen.findByRole("group", { name: "Fields found" });
    expect(follows(type, heading)).toBe(true);
    expect(follows(heading, fields)).toBe(true);
    await screen.findByRole("form", { name: "The vendor that gets paid" });
    expect(stand.asked).toBe(1);
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it.each([
    ["a customer PO", { type: "CUSTOMER_PO", ...DECIDED } as const],
    ["a proforma invoice whose type nobody decided", null],
  ])("is not asked of %s", async (_, decision) => {
    const review = serveReview({
      fields: FIELDS,
      classification: classification({ decision }),
    });
    const stand = servePayee();
    mountReview();
    await screen.findByRole("group", { name: "Fields found" });
    expect(review.listed).toBeGreaterThan(0);
    expect(screen.queryByRole("heading", { name: "Who gets paid" })).toBeNull();
    expect(stand.asked).toBe(0);
  });

  it("counts as one thing to decide, holds Confirm the document back, and lets it through once it is answered", async () => {
    const user = userEvent.setup();
    const { review, stand } = serveInvoice(payeeView());
    mountReview({ fieldsReadAs: "PROFORMA_INVOICE" });
    await user.click(await button("Confirm PO number"));
    await liveSays("PO number confirmed. 1 left.");
    // The type and the number are decided, and who gets paid is not.
    expect(screen.getByText("2 of 3 decided.")).toBeVisible();
    expect(screen.getByText("Still to decide: who gets paid.")).toBeVisible();
    expect(confirmDocument()).toBeDisabled();
    expect(confirmDocument()).toHaveAccessibleDescription(
      "Say who gets paid first.",
    );
    // With every field decided, focus goes to the one question that is left.
    await waitFor(() => {
      expect(card()).toHaveFocus();
    });

    await user.click(await button("Use vendor V-0001 Norvale Distribution"));
    await user.click(await button("Save who gets paid"));
    expect(await screen.findByText("3 of 3 decided.")).toBeVisible();
    expect(
      screen.getByText("Everything that needs you is decided."),
    ).toBeVisible();
    // The number moved the document's version, then the answer did, and each press sent the one that stood.
    expect(stand.bodies.map((body) => body.documentVersion)).toEqual([2]);
    await user.click(confirmDocument());
    await liveSays("The document is confirmed.");
    expect(review.status).toBe("CONFIRMED");
    expect(review.calls.confirm).toBe(1);
  });

  it.each([
    ["the vendor that stands", decidedVendor, "Change who gets paid"],
    ["our own paper", ownPaper, "It is a vendor's"],
  ])(
    "holds Confirm the document back while a person is changing %s, until they save or cancel",
    async (_what, payee, change) => {
      const user = userEvent.setup();
      const { review, stand } = serveInvoice(payee());
      mountReview({ fieldsReadAs: "PROFORMA_INVOICE" });
      await user.click(await button("Confirm PO number"));
      await waitFor(() => {
        expect(confirmDocument()).toBeEnabled();
      });

      await user.click(await button(change));
      expect(confirmDocument()).toBeDisabled();
      expect(confirmDocument()).toHaveAccessibleDescription(
        "Save or cancel who gets paid first.",
      );
      expect(screen.getByText("Still to decide: who gets paid.")).toBeVisible();
      await user.click(await button("Cancel"));
      expect(confirmDocument()).toBeEnabled();

      await user.click(await button(change));
      const vendor = await screen.findByRole("combobox", {
        name: /Vendor in Business Central/,
      });
      await user.clear(vendor);
      await user.type(vendor, "V-0003");
      await user.click(await screen.findByRole("option", { name: /V-0003/ }));
      await user.click(await button("Save who gets paid"));
      await waitFor(() => {
        expect(confirmDocument()).toBeEnabled();
      });
      expect(stand.payee.decision?.vendorNo).toBe("V-0003");
      await user.click(confirmDocument());
      await liveSays("The document is confirmed.");
      expect(review.calls.confirm).toBe(1);
    },
  );

  it("takes focus from the last field to the answer that is open, not to a button that cannot be used", async () => {
    const user = userEvent.setup();
    serveInvoice(decidedVendor());
    mountReview({ fieldsReadAs: "PROFORMA_INVOICE" });
    await user.click(await button("Change who gets paid"));
    await user.click(await button("Confirm PO number"));
    await liveSays("PO number confirmed. 1 left.");
    await waitFor(() => {
      expect(card()).toHaveFocus();
    });
  });

  it("asks nobody about our own paper: it is not counted, and holds nothing back", async () => {
    const user = userEvent.setup();
    serveInvoice(ownPaper());
    mountReview({ fieldsReadAs: "PROFORMA_INVOICE" });
    await screen.findByText(/^The page asks the customer to pay Spectra/);
    expect(screen.getByText("1 of 2 decided.")).toBeVisible();
    await user.click(await button("Confirm PO number"));
    await waitFor(() => {
      expect(confirmDocument()).toBeEnabled();
      expect(confirmDocument()).toHaveFocus();
    });
  });

  it("takes focus to the question when the server says that nobody has answered it", async () => {
    const user = userEvent.setup();
    const { review, stand } = serveInvoice(ownPaper());
    mountReview({ fieldsReadAs: "PROFORMA_INVOICE" });
    await user.click(await button("Confirm PO number"));
    await waitFor(() => {
      expect(confirmDocument()).toBeEnabled();
    });
    // Meanwhile somebody corrected the customer to Spectra.
    stand.payee = payeeView();
    review.fail = { status: 409, code: "CONFLICT", message: "payee_left" };
    await user.click(confirmDocument());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Say who gets paid before you confirm the document.",
    );
    await screen.findByRole("form", { name: "The vendor that gets paid" });
    await waitFor(() => {
      expect(card()).toHaveFocus();
    });
    expect(confirmDocument()).toBeDisabled();
  });

  it("asks again once the customer is corrected, because that says whose paper it is", async () => {
    const user = userEvent.setup();
    const { stand } = serveInvoice(ownPaper());
    mountReview({ fieldsReadAs: "PROFORMA_INVOICE" });
    // Until the page knows who gets paid, that counts as one thing left.
    await button("It is a vendor's");
    await user.click(await button("Confirm PO number"));
    await liveSays("PO number confirmed. None left.");
    expect(stand.asked).toBe(1);
    stand.payee = payeeView();
    await user.click(await button("Edit customer name"));
    const name = screen.getByRole("textbox", {
      name: "Value of customer name",
    });
    await user.clear(name);
    await user.type(name, "Spectra Innovations{Enter}");
    await screen.findByRole("form", { name: "The vendor that gets paid" });
    expect(stand.asked).toBe(2);
    expect(confirmDocument()).toBeDisabled();
    // What is read out counts the question that this opened.
    await liveSays("Customer name corrected. 1 left.");
  });

  it("asks again once the type is changed and changed back", async () => {
    const user = userEvent.setup();
    const { review, stand } = serveInvoice(decidedVendor());
    server.use(
      http.put("*/api/v1/documents/:id/type", async ({ request }) => {
        const { type } = (await request.json()) as { type: "PACKING_LIST" };
        review.version += 1;
        review.classification = classification({
          decision: { ...DECIDED, type },
        });
        return HttpResponse.json({
          data: {
            documentId: STORED_ID,
            status: "NEEDS_REVIEW",
            documentVersion: review.version,
            classification: review.classification,
            fieldsStarted: false,
          },
        });
      }),
    );
    mountReview({ fieldsReadAs: "PROFORMA_INVOICE" });
    const changeTo = async (type: string) => {
      await user.click(await button("Change type"));
      await choose(user, screen.getByLabelText("Type of the document"), type);
      await user.click(await button("Save type"));
    };
    await button("Change who gets paid");
    expect(stand.asked).toBe(1);
    await changeTo("Packing list");
    await waitFor(() => {
      expect(card()).toBeNull();
    });
    // Meanwhile somebody else answered for another vendor.
    stand.payee = decidedVendor({
      decision: { ...must(stand.payee.decision), vendorNo: "V-0003" },
    });
    await changeTo("Proforma invoice");
    expect(await screen.findByText("V-0003")).toBeVisible();
  });

  it("says that the document was confirmed elsewhere when a save comes too late", async () => {
    const user = userEvent.setup();
    const { review, stand } = serveInvoice(payeeView());
    mountReview({ fieldsReadAs: "PROFORMA_INVOICE" });
    await user.click(await button("Use vendor V-0001 Norvale Distribution"));
    review.status = "CONFIRMED";
    stand.payee = decidedVendor();
    stand.fail = {
      status: 409,
      code: "CONFLICT",
      details: [{ path: "documentVersion", message: "not_in_review" }],
    };
    await user.click(await button("Save who gets paid"));
    // The page asks for each of its parts again, and the answers come in any order.
    await waitFor(() => {
      expect(screen.getByText("V-0001")).toBeVisible();
      expect(
        screen.queryByRole("button", { name: "Confirm the document" }),
      ).toBeNull();
      expect(card()).toHaveFocus();
    });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "This document is not waiting for review.",
    );
  });

  it("leaves the rest of the review usable when the question cannot be asked", async () => {
    const user = userEvent.setup();
    const { stand } = serveInvoice(payeeView());
    stand.failAsk = 500;
    mountReview({ fieldsReadAs: "PROFORMA_INVOICE" });
    expect(await button("Try again")).toBeVisible();
    await user.click(await button("Confirm PO number"));
    // The page holds nothing back for what it does not know: the server has the last word.
    await waitFor(() => {
      expect(confirmDocument()).toBeEnabled();
    });
  });

  it("asks again once the document is confirmed, and shows the hold that this opened", async () => {
    const user = userEvent.setup();
    const { stand } = serveInvoice(
      decidedVendor({
        check: { outcome: "differs", differingFields: ["bankAccountNo"] },
      }),
    );
    mountReview({ fieldsReadAs: "PROFORMA_INVOICE" });
    await screen.findByText(/When you confirm the document/);
    await user.click(await button("Confirm PO number"));
    await waitFor(() => {
      expect(confirmDocument()).toBeEnabled();
    });
    stand.payee = { ...stand.payee, openHolds: 1 };
    await user.click(confirmDocument());
    expect(await screen.findByText("Payments on hold")).toBeVisible();
    expect(screen.queryByText(/When you confirm the document/)).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Change who gets paid" }),
    ).toBeNull();
  });

  it("turns the page to where a bank detail is printed, and puts a box on it", async () => {
    const user = userEvent.setup();
    serveInvoice(
      payeeView({
        details: [payeeDetail("swiftCode", { page: 2, segmentIds: ["s2"] })],
      }),
    );
    mountReview({ fieldsReadAs: "PROFORMA_INVOICE" });
    await user.click(await button("Show on page: SWIFT code"));
    expect(await screen.findByText(/Page 2 of 2/)).toBeVisible();
    expect(
      await screen.findByRole("img", {
        name: "The line you chose, on the page",
      }),
    ).toHaveAttribute("data-selected", "true");
  });
});

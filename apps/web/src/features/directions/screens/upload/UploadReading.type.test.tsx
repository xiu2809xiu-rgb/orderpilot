import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { choose } from "@/test/choose";
import { server } from "@/test/server";
import { fieldsView, serveFields } from "./fieldsHarness";
import { classification } from "./typeHarness";
import { serveReview } from "./reviewHarness";
import { STORED_ID as DOC } from "./uploadHarness";
import {
  documentView,
  reduceMotion,
  signInAsSupport,
  STORED_ID,
  upload,
} from "./uploadHarness";

// A-1 (#64): where a document at rest goes depends on the type that stands and on whether fields were read.

beforeAll(async () => {
  await i18n.loadNamespaces(["directions", "directions-intake"]);
});
beforeEach(() => {
  reduceMotion();
  signInAsSupport();
});

const ADDRESS = `/upload?document=${STORED_ID}`;
const DECIDED = {
  decidedAt: "2026-12-22T05:00:00.000Z",
  decidedById: "00000000-0000-4000-8000-000000000004",
};

function serveView(over: Record<string, unknown>) {
  server.use(
    http.get("*/api/v1/documents/:id", () =>
      HttpResponse.json({
        data: documentView({ status: "NEEDS_REVIEW", ...over }),
      }),
    ),
  );
}

describe("where a document at rest goes", () => {
  it("has the form kit's words before a form is opened, so that opening one never blanks the page", async () => {
    // Nothing else in this file asks for them.
    expect(i18n.hasLoadedNamespace("form")).toBe(false);
    serveView({
      classification: classification({ type: "CUSTOMER_PO" }),
      fieldsRead: true,
    });
    serveFields();
    upload(undefined, ADDRESS);
    await screen.findByRole("group", { name: "Fields found" });
    expect(i18n.hasLoadedNamespace("form")).toBe(true);
  });

  it("shows the fields of a customer PO whose fields were read", async () => {
    serveView({
      classification: classification({ type: "CUSTOMER_PO" }),
      fieldsRead: true,
    });
    serveFields();
    upload(undefined, ADDRESS);
    expect(
      await screen.findByRole("group", { name: "Fields found" }),
    ).toBeVisible();
    expect(
      screen.queryByText(
        /OrderPilot does not read the fields of this type yet/,
      ),
    ).toBeNull();
  });

  it("shows the type page of a packing list draft, and never asks for fields before a person decides it", async () => {
    serveView({
      classification: classification({ type: "PACKING_LIST" }),
      fieldsRead: false,
    });
    const asked = serveFields();
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText(
        "OrderPilot reads its fields once you decide it is a packing list.",
      ),
    ).toBeVisible();
    expect(screen.queryByRole("group", { name: "Fields found" })).toBeNull();
    expect(asked.count).toBe(0);
  });

  it("shows the fields of a packing list whose fields were read as a packing list", async () => {
    serveView({
      classification: classification({
        type: "PACKING_LIST",
        decision: { type: "PACKING_LIST", ...DECIDED },
      }),
      fieldsRead: true,
      fieldsReadAs: "PACKING_LIST",
    });
    serveFields({
      view: fieldsView({
        classification: classification({
          type: "PACKING_LIST",
          decision: { type: "PACKING_LIST", ...DECIDED },
        }),
      }),
    });
    upload(undefined, ADDRESS);
    expect(
      await screen.findByRole("group", { name: "Fields found" }),
    ).toBeVisible();
    expect(
      screen.getByText("A packing list prints no prices, so none are read."),
    ).toBeVisible();
  });

  it("shows the fields of a PI whose fields were read as a PI, and the type page of one whose were read as a PO (ADR 0096)", async () => {
    serveView({
      classification: classification({
        type: "PROFORMA_INVOICE",
        decision: { type: "PROFORMA_INVOICE", ...DECIDED },
      }),
      fieldsRead: true,
      fieldsReadAs: "PROFORMA_INVOICE",
    });
    const asked = serveFields();
    const view = upload(undefined, ADDRESS);
    expect(
      await screen.findByRole("group", { name: "Fields found" }),
    ).toBeVisible();
    expect(asked.count).toBeGreaterThan(0);
    view.unmount();

    serveView({
      classification: classification({ type: "PROFORMA_INVOICE" }),
      fieldsRead: true,
      fieldsReadAs: "CUSTOMER_PO",
    });
    const askedAgain = serveFields();
    upload(undefined, ADDRESS);
    expect(await screen.findByText("Proforma invoice")).toBeVisible();
    expect(screen.queryByRole("group", { name: "Fields found" })).toBeNull();
    expect(askedAgain.count).toBe(0);
  });

  it("shows the type page of an air waybill, which has no reader", async () => {
    serveView({
      classification: classification({ type: "AWB" }),
      fieldsRead: false,
    });
    const asked = serveFields();
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText(
        /OrderPilot does not read the fields of this type/,
      ),
    ).toBeVisible();
    expect(asked.count).toBe(0);
  });

  it("shows the type page of a PO draft whose fields were not read", async () => {
    serveView({
      classification: classification({ type: "CUSTOMER_PO" }),
      fieldsRead: false,
    });
    const asked = serveFields();
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText(
        "OrderPilot reads its fields once you decide it is a customer PO.",
      ),
    ).toBeVisible();
    expect(asked.count).toBe(0);
  });

  it("follows the decision, not the AI's type: a PO that a person says is a PI shows no fields, and says they were read as a PO", async () => {
    serveView({
      classification: classification({
        type: "CUSTOMER_PO",
        decision: { type: "PROFORMA_INVOICE", ...DECIDED },
      }),
      fieldsRead: true,
    });
    const asked = serveFields();
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText(
        "Its fields were read as a customer PO, so it cannot be confirmed as a proforma invoice. If it is a customer PO, change its type back. OrderPilot cannot read it again as another type yet.",
      ),
    ).toBeVisible();
    expect(asked.count).toBe(0);
  });

  it("keeps a document read before the type step as it was: its fields, with no type card", async () => {
    serveView({ classification: null, fieldsRead: true });
    serveFields();
    upload(undefined, ADDRESS);
    expect(
      await screen.findByRole("group", { name: "Fields found" }),
    ).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Document type" })).toBeNull();
  });

  it("keeps focus and the words when a decision swaps the page: a PO changed to a PI lands on Change type, and the change is announced", async () => {
    const user = userEvent.setup();
    const stand = serveReview({
      classification: classification({ type: "CUSTOMER_PO" }),
    });
    server.use(
      http.get("*/api/v1/documents/:id", () =>
        HttpResponse.json({
          data: documentView({
            id: DOC,
            status: "NEEDS_REVIEW",
            documentVersion: stand.version,
            classification: stand.classification,
            fieldsRead: true,
            counts: { pages: 2, segments: 3, characters: 100, hidden: 0 },
          }),
        }),
      ),
      http.put("*/api/v1/documents/:id/type", () => {
        stand.version += 1;
        stand.classification = classification({
          type: "CUSTOMER_PO",
          decision: { type: "PROFORMA_INVOICE", ...DECIDED },
        });
        return HttpResponse.json({
          data: {
            documentId: DOC,
            status: "NEEDS_REVIEW",
            documentVersion: stand.version,
            classification: stand.classification,
            fieldsStarted: false,
          },
        });
      }),
    );
    upload(undefined, ADDRESS);
    await user.click(
      await screen.findByRole("button", { name: "Change type" }),
    );
    await choose(
      user,
      screen.getByLabelText("Type of the document"),
      "Proforma invoice",
    );
    await user.click(screen.getByRole("button", { name: "Save type" }));
    expect(
      await screen.findByText(
        "Its fields were read as a customer PO, so it cannot be confirmed as a proforma invoice. If it is a customer PO, change its type back. OrderPilot cannot read it again as another type yet.",
      ),
    ).toBeVisible();
    expect(screen.queryByRole("group", { name: "Fields found" })).toBeNull();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Change type" })).toHaveFocus();
    });
    expect(
      screen.getByText("Type changed to Proforma invoice."),
    ).toBeInTheDocument();
  });
});

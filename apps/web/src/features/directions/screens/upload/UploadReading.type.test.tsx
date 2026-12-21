import { screen } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { server } from "@/test/server";
import { serveFields } from "./fieldsHarness";
import { classification } from "./typeHarness";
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
    expect(screen.queryByText(/read in a later version/)).toBeNull();
  });

  it("shows the type page of any other type, and never asks for fields", async () => {
    serveView({
      classification: classification({ type: "PACKING_LIST" }),
      fieldsRead: false,
    });
    const asked = serveFields();
    upload(undefined, ADDRESS);
    expect(await screen.findByText(/read in a later version/)).toBeVisible();
    expect(screen.queryByRole("group", { name: "Fields found" })).toBeNull();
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

  it("follows the decision, not the AI's type: a PO that a person says is a PI shows no fields though they are stored", async () => {
    serveView({
      classification: classification({
        type: "CUSTOMER_PO",
        decision: { type: "PROFORMA_INVOICE", ...DECIDED },
      }),
      fieldsRead: true,
    });
    const asked = serveFields();
    upload(undefined, ADDRESS);
    expect(await screen.findByText(/read in a later version/)).toBeVisible();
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
});

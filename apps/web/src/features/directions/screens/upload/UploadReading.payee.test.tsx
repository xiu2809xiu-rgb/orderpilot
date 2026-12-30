import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { beforeAll, beforeEach, expect, it } from "vitest";
import { anyFormDirty } from "@/lib/dirty-forms";
import { server } from "@/test/server";
import { fieldsView, serveFields } from "./fieldsHarness";
import { servePayee, serveVendors } from "./payeeHarness";
import { loadWords } from "./reviewMount";
import { classification } from "./typeHarness";
import {
  documentView,
  reduceMotion,
  signInAsSupport,
  STORED_ID,
  upload,
} from "./uploadHarness";

// #633: the form of who gets paid on the whole upload page, which has a guard
// of its own for the demo review. A router holds one guard at a time.

beforeAll(loadWords);
beforeEach(() => {
  reduceMotion();
  signInAsSupport();
});

const PI = classification({
  decision: {
    type: "PROFORMA_INVOICE",
    decidedAt: "2026-12-27T03:00:00.000Z",
    decidedById: "00000000-0000-4000-8000-000000000004",
  },
});

it("asks before the page is left with a vendor picked and not saved, and stays when told to", async () => {
  server.use(
    http.get("*/api/v1/documents/:id", () =>
      HttpResponse.json({
        data: documentView({
          status: "NEEDS_REVIEW",
          classification: PI,
          fieldsRead: true,
          fieldsReadAs: "PROFORMA_INVOICE",
        }),
      }),
    ),
  );
  serveFields({ view: fieldsView({ classification: PI }) });
  servePayee();
  serveVendors();
  const user = userEvent.setup();
  const { router } = upload(undefined, `/upload?document=${STORED_ID}`);
  await user.click(
    await screen.findByRole("button", {
      name: "Use vendor V-0001 Norvale Distribution",
    }),
  );
  expect(anyFormDirty()).toBe(true);

  const leave = () => {
    act(() => {
      void router.navigate("/elsewhere");
    });
  };
  leave();
  const dialog = await screen.findByRole("dialog", {
    name: "Leave without saving?",
  });
  await user.click(
    within(dialog).getByRole("button", { name: "Keep editing" }),
  );
  expect(router.state.location.pathname).toBe("/upload");
  expect(
    screen.getByRole("combobox", { name: /Vendor in Business Central/ }),
  ).toHaveValue("V-0001  Norvale Distribution");
});

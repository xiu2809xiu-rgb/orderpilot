import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { axeViolations } from "@/test/axe";
import { server } from "@/test/server";
import { fieldsView, serveFields } from "./fieldsHarness";
import {
  documentView,
  reduceMotion,
  serveFile,
  signInAsSupport,
  STORED_ID,
  upload,
} from "./uploadHarness";

// P-18, step 5 (#503): the reading has a third step, the fields, and each end
// of it is said in its own words. Decision 1 of the brief holds the table.

beforeAll(async () => {
  await i18n.loadNamespaces(["directions", "directions-intake"]);
});

beforeEach(() => {
  reduceMotion();
  signInAsSupport();
});

const ADDRESS = `/upload?document=${STORED_ID}`;

/** GET /documents/:id answers these views in turn, and then the last one for ever. */
function serveViews(...views: Record<string, unknown>[]) {
  let calls = 0;
  server.use(
    http.get("*/api/v1/documents/:id", () => {
      const view = views[Math.min(calls, views.length - 1)];
      calls += 1;
      return HttpResponse.json({ data: view });
    }),
  );
  return { calls: () => calls };
}

/** The counts of a document whose pages are stored. */
const STORED = { pages: 1, segments: 12, characters: 240, hidden: 0 };

const pageRegion = () =>
  screen.queryByRole("region", { name: /^The pages of / });

describe("the last step, the fields", () => {
  it("shows that the fields are being read, and stops asking at NEEDS_REVIEW", async () => {
    const served = serveViews(
      documentView({ status: "READING" }),
      documentView({
        status: "EXTRACTING",
        classification: { type: "CUSTOMER_PO" },
      }),
      documentView({ status: "NEEDS_REVIEW" }),
    );
    const asked = serveFields();
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText("Reading the fields", undefined, {
        timeout: 6_000,
      }),
    ).toBeVisible();
    const bar = screen.getByRole("progressbar", { name: "Reading po.pdf" });
    expect(bar).toHaveAttribute("aria-valuenow", "75");
    // The fields are asked for only when there are some to ask for.
    expect(asked.count).toBe(0);
    expect(
      await screen.findByRole(
        "group",
        { name: "Fields found" },
        { timeout: 6_000 },
      ),
    ).toBeVisible();
    expect(bar).not.toBeInTheDocument();
    expect(served.calls()).toBe(3);
    await new Promise((resolve) => setTimeout(resolve, 1_300));
    expect(served.calls()).toBe(3);
    expect(asked.count).toBe(1);
  }, 20_000);

  it("is said as a notice when the document was only too long, and as a fault when reading it failed", async () => {
    const said = async (title: string) =>
      (await screen.findByText(title)).closest('[data-slot="alert"]');
    serveViews(
      documentView({
        status: "UNSUPPORTED",
        reasonCode: "too_long",
        counts: STORED,
      }),
    );
    const view = upload(undefined, ADDRESS);
    expect(await said("Its fields were not read")).toHaveAttribute(
      "role",
      "status",
    );
    // It has come to its end, so nothing says how far it is.
    expect(screen.queryByRole("progressbar")).toBeNull();
    view.unmount();

    serveViews(
      documentView({
        status: "FAILED",
        reasonCode: "ai_unavailable",
        counts: STORED,
        canRetry: true,
      }),
    );
    upload(undefined, ADDRESS);
    expect(await said("Reading did not finish")).toHaveAttribute(
      "role",
      "alert",
    );
    expect(screen.queryByRole("progressbar")).toBeNull();
  });
});

describe("a document whose fields were not read", () => {
  it.each([
    [
      "too_long",
      /more pages or more text than the reader is shown \(6 pages, 60,000 characters at most\)/,
    ],
    [
      "too_many_lines",
      /more item lines than one order's fields hold \(40 at most\)/,
    ],
  ])(
    "says why (%s) with its code and trace id, offers no Try again, and still draws the page",
    async (code, words) => {
      serveViews(
        documentView({
          status: "UNSUPPORTED",
          reasonCode: code,
          counts: STORED,
          traceId: "trace-fields-2",
        }),
      );
      upload(undefined, ADDRESS);
      expect(await screen.findByText("Its fields were not read")).toBeVisible();
      expect(screen.getByText(words)).toBeVisible();
      expect(screen.getByText(code)).toBeVisible();
      expect(screen.getByText("trace-fields-2")).toBeVisible();
      expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
      expect(
        await screen.findByRole("region", { name: "The pages of po.pdf" }),
      ).toBeVisible();
    },
  );

  it("says the data rule held a blocked document back, with its code and trace id, and never asks for its file", async () => {
    serveViews(
      documentView({
        status: "BLOCKED_BY_POLICY",
        reasonCode: "ai_not_allowed",
        traceId: "trace-blocked-1",
      }),
    );
    const file = serveFile();
    upload(undefined, ADDRESS);
    expect(await screen.findByText("Its fields were not read")).toBeVisible();
    expect(
      screen.getByText(/The data rule does not allow this document/),
    ).toBeVisible();
    expect(screen.getByText("ai_not_allowed")).toBeVisible();
    expect(screen.getByText("trace-blocked-1")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(pageRegion()).toBeNull();
    expect(file.count).toBe(0);
  });

  it("keeps a scan's own words and shows no page for it", async () => {
    serveViews(
      documentView({ status: "UNSUPPORTED", reasonCode: "no_text_layer" }),
    );
    upload(undefined, ADDRESS);
    expect(await screen.findByText("Stored and not read")).toBeVisible();
    expect(screen.queryByText("Its fields were not read")).toBeNull();
    expect(pageRegion()).toBeNull();
  });
});

describe("a document whose fields could not be read", () => {
  it.each([
    ["ai_unavailable", /could not be reached or did not answer/],
    ["ai_timed_out", /did not answer in time/],
    ["ai_key_refused", /refused the key.*System admin/],
    ["ai_bad_answer", /answered in a form that could not be used/],
    ["ai_daily_limit", /reached its limit for today.*System admin/],
    ["fields_error", /went wrong while the fields were being checked/],
  ])(
    "says why (%s), with its code and trace id, offers Try again, and still draws the page",
    async (code, words) => {
      serveViews(
        documentView({
          status: "FAILED",
          reasonCode: code,
          counts: STORED,
          canRetry: true,
          traceId: "trace-ai-3",
        }),
      );
      upload(undefined, ADDRESS);
      expect(await screen.findByText("Reading did not finish")).toBeVisible();
      expect(screen.getByText(words)).toBeVisible();
      expect(screen.getByText(code)).toBeVisible();
      expect(screen.getByText("trace-ai-3")).toBeVisible();
      expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
      expect(
        await screen.findByRole("region", { name: "The pages of po.pdf" }),
      ).toBeVisible();
    },
  );

  it("shows no page for a failed reading of the text, whose pages are not stored", async () => {
    serveViews(
      documentView({
        status: "FAILED",
        reasonCode: "crashed",
        canRetry: true,
        counts: null,
      }),
    );
    upload(undefined, ADDRESS);
    expect(await screen.findByText("Reading did not finish")).toBeVisible();
    expect(pageRegion()).toBeNull();
  });

  it("goes on to the fields when Try again is pressed", async () => {
    const user = userEvent.setup();
    let state: "failed" | "extracting" | "review" = "failed";
    let retried = 0;
    server.use(
      http.get("*/api/v1/documents/:id", () => {
        const view =
          state === "failed"
            ? documentView({
                status: "FAILED",
                reasonCode: "ai_unavailable",
                counts: STORED,
                canRetry: true,
              })
            : documentView({
                status: state === "extracting" ? "EXTRACTING" : "NEEDS_REVIEW",
              });
        // The run is quick: the next answer is the finished one.
        if (state === "extracting") state = "review";
        return HttpResponse.json({ data: view });
      }),
      http.post("*/api/v1/documents/:id/retry", () => {
        retried += 1;
        state = "extracting";
        return HttpResponse.json(
          { data: documentView({ status: "EXTRACTING" }) },
          { status: 202 },
        );
      }),
    );
    serveFields({ view: fieldsView() });
    upload(undefined, ADDRESS);
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole(
        "group",
        { name: "Fields found" },
        { timeout: 6_000 },
      ),
    ).toBeVisible();
    expect(retried).toBe(1);
    expect(screen.queryByText("Reading did not finish")).toBeNull();
  }, 20_000);
});

describe("a sample file that was read", () => {
  it.each([
    ["po-boxed-so-0102.pdf", "NEEDS_REVIEW", 1],
    // A person has answered for it: there is nothing left to try.
    ["po-boxed-so-0102.pdf", "CONFIRMED", 0],
    ["po.pdf", "NEEDS_REVIEW", 0],
  ])(
    "has Open the demo review under its fields while they wait for a person, and no other file has (%s, %s)",
    async (name, status, offers) => {
      serveViews(documentView({ status, name }));
      serveFields();
      upload(undefined, ADDRESS);
      expect(
        await screen.findByRole("group", { name: "Fields found" }),
      ).toBeVisible();
      expect(
        screen.queryAllByRole("button", { name: "Open the demo review" }),
      ).toHaveLength(offers);
    },
  );
});

describe("accessibility of each end", () => {
  it("has no violations at NEEDS_REVIEW, when the fields were not read, when they are blocked, and when they failed", async () => {
    serveViews(documentView({ status: "NEEDS_REVIEW" }));
    serveFields();
    const review = upload(undefined, ADDRESS);
    await screen.findByRole("group", { name: "Fields found" });
    expect(await axeViolations(review.container)).toEqual([]);
    review.unmount();

    serveViews(
      documentView({
        status: "UNSUPPORTED",
        reasonCode: "too_long",
        counts: STORED,
      }),
    );
    const long = upload(undefined, ADDRESS);
    await screen.findByText("Its fields were not read");
    expect(await axeViolations(long.container)).toEqual([]);
    long.unmount();

    serveViews(
      documentView({
        status: "BLOCKED_BY_POLICY",
        reasonCode: "ai_not_allowed",
      }),
    );
    const blocked = upload(undefined, ADDRESS);
    await screen.findByText("Its fields were not read");
    expect(await axeViolations(blocked.container)).toEqual([]);
    blocked.unmount();

    serveViews(
      documentView({
        status: "FAILED",
        reasonCode: "ai_timed_out",
        counts: STORED,
        canRetry: true,
      }),
    );
    const failed = upload(undefined, ADDRESS);
    await screen.findByText("Reading did not finish");
    expect(await axeViolations(failed.container)).toEqual([]);
  }, 40_000);
});

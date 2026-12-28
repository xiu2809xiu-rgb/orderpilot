import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { axeViolations } from "@/test/axe";
import { held } from "@/test/held";
import { server } from "@/test/server";
import { watchProgress } from "@/test/watchProgress";
import {
  documentView,
  reduceMotion,
  signInAsSupport,
  STORED_ID,
  upload,
} from "./uploadHarness";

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

const steps = () => screen.findByRole("list", { name: /^Steps for / });

describe("following the reading of a stored document", () => {
  it("shows each step as the server reports it, about once a second, until the text is read", async () => {
    const served = serveViews(
      documentView({ status: "UPLOADED" }),
      documentView({ status: "READING" }),
      documentView({ status: "READ" }),
    );
    upload(undefined, ADDRESS);
    const list = await steps();
    // Once stored, two steps wait: the text, then the fields.
    expect(within(list).getAllByText("Waiting")).toHaveLength(2);
    expect(screen.queryByText(/^Read \d+ page/)).toBeNull();
    await waitFor(
      () => {
        expect(within(list).getByText("In progress")).toBeVisible();
      },
      { timeout: 4_000 },
    );
    expect(
      await screen.findByText("Read 1 page and 12 pieces of text", undefined, {
        timeout: 4_000,
      }),
    ).toBeVisible();
    expect(within(list).getAllByText("Done")).toHaveLength(2);
    expect(screen.getByText("Its fields come in the next step.")).toBeVisible();
    // Three answers, and no more once it is read.
    expect(served.calls()).toBe(3);
    await new Promise((resolve) => setTimeout(resolve, 1_300));
    expect(served.calls()).toBe(3);
  }, 15_000);

  it("picks up where it was after a reload: the document is in the address", async () => {
    serveViews(documentView({ status: "READ" }));
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText("Read 1 page and 12 pieces of text"),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Read with Spark" }),
    ).toBeNull();
    // Nothing was pressed on this page, so focus is left where it is.
    expect(
      screen.getByRole("heading", { name: "Reading your document" }),
    ).not.toHaveFocus();
  });

  it("says pages and pieces in the plural, and how many pieces may not be seen", async () => {
    serveViews(
      documentView({
        counts: { pages: 2, segments: 143, characters: 3_000, hidden: 3 },
      }),
    );
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText("Read 2 pages and 143 pieces of text"),
    ).toBeVisible();
    expect(
      screen.getByText(/3 pieces of text may not be visible on the page/),
    ).toBeVisible();
  });

  it("says a scan is stored and not read, with its reason", async () => {
    serveViews(
      documentView({
        status: "UNSUPPORTED",
        reasonCode: "no_text_layer",
        counts: null,
      }),
    );
    upload(undefined, ADDRESS);
    expect(await screen.findByText("Stored and not read")).toBeVisible();
    expect(screen.getByText(/This looks like a scan/)).toBeVisible();
  });

  it("says a file nobody stated to be synthetic is stored and not read", async () => {
    serveViews(
      documentView({
        status: "UNSUPPORTED",
        reasonCode: "not_attested",
        attested: false,
        counts: null,
      }),
    );
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText(
        /You did not say this file is synthetic demo data/,
      ),
    ).toBeVisible();
  });

  it.each([
    ["active_content", /holds a script, an action, an attachment/],
    ["encrypted", /encrypted or protected with a password/],
    ["too_many_pages", /more pages than can be read/],
    ["too_much_text", /more text than can be read/],
    ["too_large_unpacked", /unpacks to far more data/],
    ["unreadable", /could not be opened as a PDF/],
  ])(
    "says why a refused file was refused (%s), with its code, its trace id and that the copy is gone",
    async (code, words) => {
      serveViews(
        documentView({
          status: "REFUSED",
          reasonCode: code,
          counts: null,
          traceId: "trace-run-3",
          objectDeleted: true,
        }),
      );
      upload(undefined, ADDRESS);
      expect(await screen.findByText("This file was refused")).toBeVisible();
      expect(screen.getByText(words)).toBeVisible();
      expect(screen.getByText(code)).toBeVisible();
      expect(screen.getByText(/The stored copy was deleted/)).toBeVisible();
      expect(screen.getByText("trace-run-3")).toBeVisible();
      expect(
        screen.getByRole("button", { name: "Copy Reason code" }),
      ).toBeVisible();
      expect(
        screen.getByRole("button", { name: "Copy Trace ID" }),
      ).toBeVisible();
    },
  );

  it("does not say the stored copy was deleted while it still exists and waits for the sweep", async () => {
    serveViews(
      documentView({
        status: "REFUSED",
        reasonCode: "active_content",
        counts: null,
        objectDeleted: false,
      }),
    );
    upload(undefined, ADDRESS);
    expect(await screen.findByText("This file was refused")).toBeVisible();
    expect(
      screen.getByText("The stored copy will be deleted shortly."),
    ).toBeVisible();
    expect(screen.queryByText(/The stored copy was deleted/)).toBeNull();
  });

  it("shows the trace id of a read that failed, to quote", async () => {
    serveViews(
      documentView({
        status: "FAILED",
        reasonCode: "crashed",
        canRetry: true,
        counts: null,
        traceId: "trace-run-8",
      }),
    );
    upload(undefined, ADDRESS);
    expect(await screen.findByText("Reading did not finish")).toBeVisible();
    expect(screen.getByText("trace-run-8")).toBeVisible();
    expect(screen.getByRole("button", { name: "Copy Trace ID" })).toBeVisible();
  });

  it("offers Try again for a failed read, starts a new run and follows it", async () => {
    const user = userEvent.setup();
    const answer = held();
    let retried = 0;
    let state: "failed" | "again" = "failed";
    server.use(
      http.get("*/api/v1/documents/:id", () =>
        HttpResponse.json({
          data:
            state === "failed"
              ? documentView({
                  status: "FAILED",
                  reasonCode: "timed_out",
                  canRetry: true,
                  counts: null,
                })
              : documentView({ status: "READ" }),
        }),
      ),
      http.post("*/api/v1/documents/:id/retry", async () => {
        retried += 1;
        await answer.promise;
        state = "again";
        return HttpResponse.json(
          { data: documentView({ status: "UPLOADED" }) },
          { status: 202 },
        );
      }),
    );
    upload(undefined, ADDRESS);
    expect(await screen.findByText("Reading did not finish")).toBeVisible();
    expect(
      screen.getByText("Reading took too long and was stopped."),
    ).toBeVisible();
    const again = screen.getByRole("button", { name: "Try again" });
    const seen = watchProgress(again);
    await user.click(again);
    expect(again).toHaveAttribute("data-progress", "working");
    answer.release();
    expect(
      await screen.findByText("Read 1 page and 12 pieces of text", undefined, {
        timeout: 4_000,
      }),
    ).toBeVisible();
    expect(retried).toBe(1);
    expect(seen).toEqual(["at rest", "working", "gone"]);
  }, 15_000);

  it("says no tries are left when a failed document cannot be read again", async () => {
    serveViews(
      documentView({
        status: "FAILED",
        reasonCode: "crashed",
        canRetry: false,
        counts: null,
      }),
    );
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText(/tried the most times it can be/),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("says so when Try again itself fails", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/api/v1/documents/:id", () =>
        HttpResponse.json({
          data: documentView({
            status: "FAILED",
            reasonCode: "crashed",
            canRetry: true,
            counts: null,
          }),
        }),
      ),
      http.post("*/api/v1/documents/:id/retry", () =>
        HttpResponse.json(
          {
            error: {
              code: "CONFLICT",
              message: "no",
              traceId: "t-1",
              details: null,
            },
          },
          { status: 409 },
        ),
      ),
    );
    upload(undefined, ADDRESS);
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    expect(
      await screen.findByText("Could not start reading again"),
    ).toBeVisible();
  });

  it("shows the error with its trace id and offers to check again when the server cannot be asked", async () => {
    const user = userEvent.setup();
    let fail = true;
    server.use(
      http.get("*/api/v1/documents/:id", () =>
        fail
          ? HttpResponse.json(
              {
                error: {
                  code: "INTERNAL_ERROR",
                  message: "down",
                  traceId: "trace-poll-9",
                  details: null,
                },
              },
              { status: 503 },
            )
          : HttpResponse.json({ data: documentView() }),
      ),
    );
    upload(undefined, ADDRESS);
    expect(
      await screen.findByText(
        "Could not check how reading is going",
        undefined,
        {
          timeout: 5_000,
        },
      ),
    ).toBeVisible();
    expect(screen.getByText("trace-poll-9")).toBeVisible();
    // The trace id can be copied, as it can on the page failure.
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined);
    await user.click(screen.getByRole("button", { name: /copy trace id/i }));
    expect(writeText).toHaveBeenCalledWith("trace-poll-9");
    fail = false;
    await user.click(screen.getByRole("button", { name: "Check again" }));
    expect(
      await screen.findByText("Read 1 page and 12 pieces of text"),
    ).toBeVisible();
  }, 15_000);

  it("says plainly that a document in the address cannot be reached, with its trace id and only a way out", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("*/api/v1/documents/:id", () =>
        HttpResponse.json(
          {
            error: {
              code: "NOT_FOUND",
              message: "not found",
              traceId: "trace-gone-4",
              details: null,
            },
          },
          { status: 404 },
        ),
      ),
    );
    const { router } = upload(undefined, ADDRESS);
    // A 404 is not a failure to check again: it is said as a notice.
    expect(
      await screen.findByText(
        "This upload was removed, or it is not one of yours.",
        undefined,
        {
          timeout: 5_000,
        },
      ),
    ).toBeVisible();
    expect(
      screen.queryByText("Could not check how reading is going"),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: "Check again" })).toBeNull();
    expect(screen.getByText("trace-gone-4")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Add another file" }));
    expect(
      await screen.findByRole("button", { name: "Read with Spark" }),
    ).toBeVisible();
    expect(router.state.location.search).toBe("");
  }, 15_000);

  it("shows the error above the steps when a later answer fails, instead of going on saying In progress", async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(
      http.get("*/api/v1/documents/:id", () => {
        calls += 1;
        return calls === 1
          ? HttpResponse.json({ data: documentView({ status: "READING" }) })
          : HttpResponse.json(
              {
                error: {
                  code: "INTERNAL_ERROR",
                  message: "down",
                  traceId: "trace-later-5",
                  details: null,
                },
              },
              { status: 503 },
            );
      }),
    );
    const { router } = upload(undefined, ADDRESS);
    await steps();
    expect(
      await screen.findByText(
        "Could not check how reading is going",
        undefined,
        {
          timeout: 8_000,
        },
      ),
    ).toBeVisible();
    expect(screen.getByText("trace-later-5")).toBeVisible();
    expect(await steps()).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Add another file" }));
    expect(
      await screen.findByRole("button", { name: "Read with Spark" }),
    ).toBeVisible();
    expect(router.state.location.search).toBe("");
  }, 20_000);

  it("goes back to adding a file, and drops the document from the address", async () => {
    const user = userEvent.setup();
    serveViews(documentView());
    const { router } = upload(undefined, ADDRESS);
    await user.click(
      await screen.findByRole("button", { name: "Add another file" }),
    );
    expect(
      await screen.findByRole("button", { name: "Read with Spark" }),
    ).toBeVisible();
    expect(router.state.location.search).toBe("");
  });

  it("ignores a document in the address that is not an id", async () => {
    const asked = vi.fn();
    server.use(
      http.get("*/api/v1/documents/:id", () => {
        asked();
        return HttpResponse.json({ data: documentView() });
      }),
    );
    upload(undefined, "/upload?document=not-an-id");
    expect(
      await screen.findByRole("button", { name: "Read with Spark" }),
    ).toBeVisible();
    expect(asked).not.toHaveBeenCalled();
  });

  it("has no accessibility violations while it reads, once it is read, and when it was refused", async () => {
    serveViews(documentView({ status: "READING" }));
    const view = upload(undefined, ADDRESS);
    await steps();
    expect(await axeViolations(view.container)).toEqual([]);
    view.unmount();

    serveViews(documentView());
    const done = upload(undefined, ADDRESS);
    await screen.findByText("Read 1 page and 12 pieces of text");
    expect(await axeViolations(done.container)).toEqual([]);
    done.unmount();

    serveViews(
      documentView({
        status: "REFUSED",
        reasonCode: "encrypted",
        counts: null,
      }),
    );
    const refused = upload(undefined, ADDRESS);
    await screen.findByText("This file was refused");
    expect(await axeViolations(refused.container)).toEqual([]);
  }, 30_000);
});

import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import {
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";
import i18n from "@/i18n";
import { HeldChanges } from "@/lib/live/held-changes";
import { LiveRefresher } from "@/lib/live/live-refresher";
import { createQueryClient } from "@/lib/query";
import { axeViolations } from "@/test/axe";
import { errorBody } from "@/test/fixtures";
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

const bar = () => screen.findByRole("progressbar", { name: /^Reading / });
/** The next thing the card says it is doing; the server is asked once a second. */
const says = (words: string) =>
  screen.findByText(words, undefined, { timeout: 4_000 });

describe("following the reading of a stored document", () => {
  it("shows how far the server is, about once a second, in one bar until the text is read", async () => {
    const served = serveViews(
      documentView({ status: "UPLOADED" }),
      documentView({ status: "READING" }),
      documentView({ status: "EXTRACTING" }),
      documentView({ status: "READ" }),
    );
    upload(undefined, ADDRESS);
    expect(await says("Waiting for its turn")).toBeVisible();
    const seen = await bar();
    const at = () => seen.getAttribute("aria-valuetext");
    // It is stored, and that is the first of the four.
    expect(seen).toHaveAttribute("aria-valuenow", "25");
    expect(at()).toBe("Step 2 of 4, Waiting for its turn");
    expect(screen.queryByText(/^Read \d+ page/)).toBeNull();
    expect(await says("Reading the text")).toBeVisible();
    expect(seen).toHaveAttribute("aria-valuenow", "25");
    expect(await says("Finding out what it is")).toBeVisible();
    // The same bar has gone on.
    expect(seen).toHaveAttribute("aria-valuenow", "50");
    expect(at()).toBe("Step 3 of 4, Finding out what it is");
    expect(await says("Read 1 page and 12 pieces of text")).toBeVisible();
    // What was read takes its place.
    expect(seen).not.toBeInTheDocument();
    expect(screen.getByText("Its fields come in the next step.")).toBeVisible();
    // Four answers, and no more once it is read.
    expect(served.calls()).toBe(4);
    await new Promise((resolve) => setTimeout(resolve, 1_300));
    expect(served.calls()).toBe(4);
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
    expect(screen.getByRole("heading", { name: "po.pdf" })).not.toHaveFocus();
    expect(screen.getByText("13 B, fingerprint a1b2c3d4e5f6")).toBeVisible();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("shows the shape of the card while the document is looked up", async () => {
    const answer = held();
    server.use(
      http.get("*/api/v1/documents/:id", async () => {
        await answer.promise;
        return HttpResponse.json({ data: documentView() });
      }),
    );
    upload(undefined, ADDRESS);
    const words = await screen.findByText("Looking up your document");
    expect(words.closest('[role="status"]')).toHaveAttribute(
      "aria-busy",
      "true",
    );
    // How far it is, nobody knows yet.
    expect(screen.queryByRole("progressbar")).toBeNull();
    answer.release();
    expect(
      await screen.findByRole("heading", { name: "po.pdf" }),
    ).toBeVisible();
    expect(screen.queryByText("Looking up your document")).toBeNull();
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
    const client = createQueryClient();
    client.setQueryData(["something", "else"], "on the page");
    upload(client, ADDRESS);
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
    // It asks about this document again, and about nothing else.
    expect(client.getQueryState(["something", "else"])?.isInvalidated).toBe(
      false,
    );
    expect(seen).toEqual(["at rest", "working", "gone"]);
    // The button has gone with its message, and the keyboard is still in the card.
    expect(screen.getByRole("heading", { name: "po.pdf" })).toHaveFocus();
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
    const answer = held();
    let fail = true;
    server.use(
      http.get("*/api/v1/documents/:id", async () => {
        if (!fail) await answer.promise;
        return fail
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
          : HttpResponse.json({ data: documentView() });
      }),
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
    const check = screen.getByRole("button", { name: "Check again" });
    const seen = watchProgress(check);
    // From the press on it answers, so no question of the page's own is first.
    check.addEventListener("click", () => {
      fail = false;
    });
    await user.click(check);
    expect(check).toHaveAttribute("data-progress", "working");
    answer.release();
    expect(
      await screen.findByText("Read 1 page and 12 pieces of text"),
    ).toBeVisible();
    expect(seen).toEqual(["at rest", "working", "gone"]);
    // The same card, so the keyboard keeps its place in it.
    expect(screen.getByRole("heading", { name: "po.pdf" })).toHaveFocus();
  }, 15_000);

  it("keeps the reason where it is while it asks again, and goes on by itself once it is told", async () => {
    let calls = 0;
    let fail = true;
    server.use(
      http.get("*/api/v1/documents/:id", () => {
        calls += 1;
        return fail
          ? HttpResponse.json(errorBody("INTERNAL_ERROR"), { status: 503 })
          : HttpResponse.json({ data: documentView() });
      }),
    );
    upload(undefined, ADDRESS);
    const reason = await says("Could not check how reading is going");
    const before = calls;
    // Asked once more before it says so, and not again and again.
    expect(before).toBe(2);
    await waitFor(
      () => {
        expect(calls).toBeGreaterThan(before + 2);
      },
      { timeout: 8_000 },
    );
    // The very same words: nothing took their place meanwhile.
    expect(reason).toBeInTheDocument();
    expect(screen.queryByText("Looking up your document")).toBeNull();
    fail = false;
    expect(await says("Read 1 page and 12 pieces of text")).toBeVisible();
    expect(reason).not.toBeInTheDocument();
  }, 20_000);

  it("says plainly that a document in the address cannot be reached, with its trace id and only a way out", async () => {
    const user = userEvent.setup();
    let calls = 0;
    server.use(
      http.get("*/api/v1/documents/:id", () => {
        calls += 1;
        return HttpResponse.json(errorBody("NOT_FOUND", "trace-gone-4"), {
          status: 404,
        });
      }),
    );
    const client = createQueryClient();
    const { router } = upload(client, ADDRESS);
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
    // It does not come back, so nobody asks on, also when other documents change.
    const live = new LiveRefresher(
      client,
      new HeldChanges(client),
      () => false,
      () => Promise.resolve(true),
    );
    onTestFinished(() => {
      live.stop();
    });
    live.told(["documents"]);
    await new Promise((resolve) => setTimeout(resolve, 2_200));
    expect(calls).toBe(1);
    await user.click(screen.getByRole("button", { name: "Add another file" }));
    expect(
      await screen.findByRole("button", { name: "Read with Spark" }),
    ).toBeVisible();
    expect(router.state.location.search).toBe("");
  }, 15_000);

  it("shows the error above the bar when a later answer fails, and the bar has no light: nobody knows whether it goes on", async () => {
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
    const lit = async () =>
      (await bar()).querySelectorAll("[data-running]").length;
    expect(await lit()).toBe(1);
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
    expect(await lit()).toBe(0);
    await user.click(screen.getByRole("button", { name: "Add another file" }));
    expect(
      await screen.findByRole("button", { name: "Read with Spark" }),
    ).toBeVisible();
    expect(router.state.location.search).toBe("");
  }, 20_000);

  it("says only that it was removed when that happens elsewhere while it is read", async () => {
    let calls = 0;
    server.use(
      http.get("*/api/v1/documents/:id", () => {
        calls += 1;
        return calls === 1
          ? HttpResponse.json({ data: documentView({ status: "READING" }) })
          : HttpResponse.json(errorBody("NOT_FOUND"), { status: 404 });
      }),
    );
    upload(undefined, ADDRESS);
    await bar();
    expect(
      await says("This upload was removed, or it is not one of yours."),
    ).toBeVisible();
    // Nothing is read any more, there is nothing to delete, and a removed file has no name.
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete upload" })).toBeNull();
    expect(screen.queryByText("po.pdf")).toBeNull();
    expect(
      screen.getByRole("heading", { name: "Your document" }),
    ).toBeVisible();
    expect(
      screen.getAllByRole("button", { name: "Add another file" }),
    ).toHaveLength(1);
    expect(screen.queryByText("Reading is finished")).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 2_200));
    expect(calls).toBe(2);
  }, 15_000);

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
    await bar();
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

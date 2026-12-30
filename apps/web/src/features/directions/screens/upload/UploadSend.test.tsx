import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import i18n from "@/i18n";
import { axeViolations } from "@/test/axe";
import { held } from "@/test/held";
import { holdTimers } from "@/test/holdTimers";
import { must } from "@/test/must";
import { server } from "@/test/server";
import { useWorkStatus } from "@/components/common/workStatus";
import { watchProgress } from "@/test/watchProgress";
import {
  answer,
  documentView,
  pdf,
  reduceMotion,
  serveStore,
  signInAsSupport,
  stubDemo,
  upload,
  type User,
} from "./uploadHarness";

beforeAll(async () => {
  await i18n.loadNamespaces(["directions", "directions-intake"]);
});

beforeEach(() => {
  reduceMotion();
  signInAsSupport();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A file added and checked, with the screen open. */
const addPdfs = (...files: File[]) => addTo(upload(), ...files);
async function addTo(view: ReturnType<typeof upload>, ...files: File[]) {
  const user = userEvent.setup({ applyAccept: false });
  await user.upload(await screen.findByLabelText("Documents to upload"), files);
  await waitFor(() => {
    expect(screen.queryAllByRole("progressbar")).toHaveLength(0);
  });
  return { user, ...view };
}

const read = () => screen.getByRole("button", { name: "Read with Spark" });
const card = (name: string) => screen.findByRole("heading", { name });

/**
 * Answers POST /documents only once the test lets it go, so the file stays on its
 * way: stored, or refused with this status. The document can be read by then.
 */
function serveSlowly(name: string, refusal?: number) {
  const gate = held();
  const seen = { calls: 0 };
  server.use(
    http.get("*/api/v1/documents/:id", ({ params }) =>
      HttpResponse.json({ data: documentView({ name, id: params.id }) }),
    ),
    http.post("*/api/v1/documents", async () => {
      seen.calls += 1;
      await gate.promise;
      return refusal === undefined
        ? HttpResponse.json(
            {
              data: {
                ...documentView({ name, status: "UPLOADED" }),
                id: SLOW_ID,
                duplicate: false,
              },
            },
            { status: 202 },
          )
        : HttpResponse.json(
            {
              error: {
                code: "VALIDATION_FAILED",
                message: "refused",
                traceId: "trace-doc-9",
                details: [{ path: "document", message: "encrypted" }],
              },
            },
            { status: refusal },
          );
    }),
  );
  return { release: gate.release, calls: () => seen.calls };
}
const SLOW_ID = "0192b2b0-0000-7000-8000-000000000a02";
/** The form makes way for the card once sending has taken this long: held until a test lets it. */
const holdCard = () => holdTimers(400);
/** The demo's own reading ends this long after its last step, with less motion: held as well. */
const holdDemo = () => holdTimers(50);

function refuse(
  status: number,
  body: { code: string; details: { path: string; message: string }[] | null },
) {
  server.use(
    http.post("*/api/v1/documents", () =>
      HttpResponse.json(
        { error: { message: "refused", traceId: "trace-doc-7", ...body } },
        { status },
      ),
    ),
  );
}

describe("sending a file to be stored", () => {
  it("keeps Read off until the question is answered, with no answer chosen at first", async () => {
    const seen = serveStore();
    const { user } = await addPdfs(pdf("po.pdf"));
    expect(read()).toBeDisabled();
    for (const name of [
      "Synthetic demo data: I made this file",
      "A real document",
    ]) {
      expect(screen.getByRole("radio", { name })).toHaveAttribute(
        "aria-checked",
        "false",
      );
    }
    await user.click(read());
    expect(seen).toHaveLength(0);
    await answer(user, "synthetic");
    expect(read()).toBeEnabled();
  });

  it("sends the file as a PDF with its name percent-encoded and the statement that it is synthetic, then follows its reading, with its name, size and fingerprint", async () => {
    const seen = serveStore();
    // Its real bytes go out, and not the words "[object File]", which are 13 too.
    const { user } = await addPdfs(
      new File(
        [new TextEncoder().encode("%PDF-1.7 a purchase order")],
        "PO 4501 \u2013 Acme.pdf",
        { type: "application/pdf" },
      ),
    );
    await answer(user, "synthetic");
    // The upload waits 60 seconds: the page's other calls keep the client's 15.
    const timeout = vi.spyOn(AbortSignal, "timeout");
    try {
      await user.click(read());
      expect(
        await screen.findByText("Read 1 page and 12 pieces of text"),
      ).toBeVisible();
      expect(timeout.mock.calls.map(([ms]) => ms)).toContain(60_000);
    } finally {
      timeout.mockRestore();
    }
    expect(await card("PO 4501 \u2013 Acme.pdf")).toBeVisible();
    expect(screen.getByText("13 B, fingerprint a1b2c3d4e5f6")).toBeVisible();
    expect(screen.getByText("Its fields come in the next step.")).toBeVisible();
    expect(seen).toHaveLength(1);
    const request = must(seen[0]);
    expect(request.headers.get("Content-Type")).toBe("application/pdf");
    expect(request.headers.get("X-File-Name")).toBe(
      encodeURIComponent("PO 4501 \u2013 Acme.pdf"),
    );
    expect(request.headers.get("X-File-Name")).not.toContain("\u2013");
    expect(request.headers.get("X-Synthetic-Attested")).toBe("true");
    expect(request.bytes).toBe(25);
    // No reading starts for a file that is not one of the two samples.
    expect(
      screen.queryByRole("heading", { name: "Review what Spark read" }),
    ).toBeNull();
  });

  it("takes the place of the add form in the history when it follows the stored file, so Back leaves the page", async () => {
    serveStore();
    const { user, router } = await addPdfs(pdf("po.pdf"));
    await answer(user, "synthetic");
    await user.click(read());
    expect(
      await screen.findByText("Read 1 page and 12 pieces of text"),
    ).toBeVisible();
    expect(router.state.historyAction).toBe("REPLACE");
    expect(router.state.location.search).toContain("document=");
  });

  it("moves focus to the reading card's heading when the stored file takes the place of Read, and to the add form's heading on Add another file", async () => {
    serveStore();
    const user = userEvent.setup({ applyAccept: false });
    upload();
    // A fresh page leaves focus where it is: nothing was pressed.
    expect(
      await screen.findByRole("heading", { name: "Add documents" }),
    ).not.toHaveFocus();
    await user.upload(await screen.findByLabelText("Documents to upload"), [
      pdf("po.pdf"),
    ]);
    await waitFor(() => {
      expect(screen.queryAllByRole("progressbar")).toHaveLength(0);
    });
    await answer(user, "synthetic");
    await user.click(read());
    const heading = await card("po.pdf");
    expect(heading).toHaveFocus();
    // The heading keeps focus while the card fills in with what was read.
    expect(
      await screen.findByText("Read 1 page and 12 pieces of text"),
    ).toBeVisible();
    expect(heading).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Add another file" }));
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Add documents" }),
      ).toHaveFocus();
    });
  });

  it("leaves focus alone when Back and Forward bring a card back, since no button was pressed", async () => {
    serveStore();
    const user = userEvent.setup({ applyAccept: false });
    const { router } = upload();
    await user.upload(await screen.findByLabelText("Documents to upload"), [
      pdf("po.pdf"),
    ]);
    await waitFor(() => {
      expect(screen.queryAllByRole("progressbar")).toHaveLength(0);
    });
    await answer(user, "synthetic");
    await user.click(read());
    await screen.findByText("Read 1 page and 12 pieces of text");
    await user.click(screen.getByRole("button", { name: "Add another file" }));
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Add documents" }),
      ).toHaveFocus();
    });

    // Focus is taken off the heading, as moving about the page would.
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    await act(async () => {
      await router.navigate(-1);
    });
    expect(await card("po.pdf")).not.toHaveFocus();
    await act(async () => {
      await router.navigate(1);
    });
    const form = await screen.findByRole("heading", { name: "Add documents" });
    expect(form).not.toHaveFocus();
  });

  it("sends a real document with no statement, and says that only synthetic demo data may be used here", async () => {
    const seen = serveStore();
    const { user } = await addPdfs(pdf("real.pdf"));
    await answer(user, "real");
    expect(
      screen.getByText(
        /Only synthetic demo data may be used here\. A real document is stored/,
      ),
    ).toBeVisible();
    await user.click(read());
    expect(
      await screen.findByText("Read 1 page and 12 pieces of text"),
    ).toBeVisible();
    expect(must(seen[0]).headers.has("X-Synthetic-Attested")).toBe(false);
  });

  it("sends only the first of several files, and says so on the others", async () => {
    const seen = serveStore();
    const { user } = await addPdfs(pdf("a.pdf"), pdf("b.pdf"), pdf("c.pdf"));
    const rows = within(
      screen.getByRole("list", { name: "Files to read" }),
    ).getAllByRole("listitem");
    expect(
      within(must(rows[1])).getByText("Not sent: only the first file is sent"),
    ).toBeVisible();
    await answer(user, "synthetic");
    await user.click(read());
    await screen.findByText("Read 1 page and 12 pieces of text");
    expect(seen).toHaveLength(1);
    expect(must(seen[0]).headers.get("X-File-Name")).toBe("a.pdf");
  });

  it("shows a ring on Read at first, and when it takes longer one card for the file that stays until it is read", async () => {
    const showCard = holdCard();
    const store = serveSlowly("slow.pdf");
    const { user } = await addPdfs(pdf("slow.pdf"));
    await answer(user, "synthetic");
    await user.click(read());
    expect(read()).toHaveAttribute("data-progress", "working");
    expect(read()).toHaveFocus();
    // A second press while it works is nothing.
    await user.click(read());
    showCard();
    const heading = await card("slow.pdf");
    expect(heading).toHaveFocus();
    expect(
      screen.getByRole("progressbar", { name: "Reading slow.pdf" }),
    ).toBeVisible();
    // The form is out of sight.
    expect(
      screen.queryByRole("button", { name: "Read with Spark" }),
    ).toBeNull();
    store.release();
    expect(
      await screen.findByText("Read 1 page and 12 pieces of text"),
    ).toBeVisible();
    // The same card, with the same heading, which still has the focus.
    expect(heading).toHaveFocus();
    expect(store.calls()).toBe(1);
  });

  it("goes on in the same card when the server stores the file under another name", async () => {
    const store = serveSlowly("sent before.pdf");
    const { user } = await addPdfs(pdf("slow.pdf"));
    await answer(user, "synthetic");
    await user.click(read());
    const heading = await card("slow.pdf");
    store.release();
    expect(await card("sent before.pdf")).toBe(heading);
    expect(heading).toHaveFocus();
  });

  it("follows the next file in one card as well", async () => {
    serveStore();
    const { user } = await addPdfs(pdf("first.pdf"), pdf("second.pdf"));
    await answer(user, "synthetic");
    await user.click(read());
    await screen.findByText("Read 1 page and 12 pieces of text");
    const store = serveSlowly("second.pdf");
    await user.click(screen.getByRole("button", { name: "Add another file" }));
    await answer(user, "synthetic");
    await user.click(read());
    const heading = await card("second.pdf");
    store.release();
    expect(
      await screen.findByText("Read 1 page and 12 pieces of text"),
    ).toBeVisible();
    expect(heading).toHaveFocus();
  });

  it("takes no other answer to the question while the file is on its way", async () => {
    const store = serveSlowly("slow.pdf");
    const { user } = await addPdfs(pdf("slow.pdf"));
    await answer(user, "synthetic");
    const real = screen.getByRole("radio", { name: "A real document" });
    expect(real).toBeEnabled();
    await user.click(read());
    expect(real).toBeDisabled();
    store.release();
    await screen.findByText("Read 1 page and 12 pieces of text");
  });

  it("tells a screen reader that it works for as long as the file is on its way, also behind the card", async () => {
    const store = serveSlowly("slow.pdf");
    const { user } = await addPdfs(pdf("slow.pdf"));
    await answer(user, "synthetic");
    await user.click(read());
    await card("slow.pdf");
    // The Toaster says "Working on it" while this counts more than none.
    await waitFor(() => {
      expect(useWorkStatus.getState().slow).toBe(1);
    });
    store.release();
    await screen.findByText("Read 1 page and 12 pieces of text");
    expect(useWorkStatus.getState().slow).toBe(0);
  });

  it("stops the file on Cancel, and brings the form back as it was, with the focus on Read", async () => {
    const store = serveSlowly("slow.pdf");
    const { user, router } = await addPdfs(pdf("slow.pdf"));
    await answer(user, "synthetic");
    await user.click(read());
    await card("slow.pdf");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => {
      expect(read()).toHaveFocus();
    });
    expect(read()).toBeEnabled();
    expect(read()).not.toHaveAttribute("data-progress");
    expect(screen.queryByRole("heading", { name: "slow.pdf" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(
      screen.getByRole("radio", {
        name: "Synthetic demo data: I made this file",
      }),
    ).toHaveAttribute("aria-checked", "true");
    // An answer that comes now is nobody's.
    store.release();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(router.state.location.search).toBe("");
    // The file is still in the list and can be sent again.
    await user.click(read());
    expect(
      await screen.findByText("Read 1 page and 12 pieces of text"),
    ).toBeVisible();
    expect(store.calls()).toBe(2);
  });

  it("brings the form back with the reason when the file is refused after a while, and the focus to Read", async () => {
    const store = serveSlowly("slow.pdf", 400);
    const { user } = await addPdfs(pdf("slow.pdf"));
    await answer(user, "synthetic");
    await user.click(read());
    await card("slow.pdf");
    store.release();
    expect(await screen.findByText(/This PDF is protected/)).toBeVisible();
    expect(screen.queryByRole("heading", { name: "slow.pdf" })).toBeNull();
    expect(read()).toHaveFocus();
  });

  it("leaves focus where a person has moved it when the file is refused at once: the form never went", async () => {
    refuse(400, {
      code: "VALIDATION_FAILED",
      details: [{ path: "document", message: "encrypted" }],
    });
    const { user } = await addPdfs(pdf("po.pdf"));
    await answer(user, "synthetic");
    const seen = watchProgress(read());
    await user.click(read());
    const choose = screen.getByRole("button", { name: "Choose files" });
    choose.focus();
    expect(await screen.findByText(/This PDF is protected/)).toBeVisible();
    expect(choose).toHaveFocus();
    expect(seen).toEqual(["at rest", "working", "at rest"]);
  });

  it("stops a file that is taken out of the list while it is on its way", async () => {
    const showCard = holdCard();
    const store = serveSlowly("slow.pdf");
    const { user, router } = await addPdfs(pdf("slow.pdf"));
    await answer(user, "synthetic");
    await user.click(read());
    await user.click(screen.getByRole("button", { name: "Remove slow.pdf" }));
    showCard();
    store.release();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600));
    });
    expect(read()).toBeDisabled();
    expect(screen.queryByRole("heading", { name: "slow.pdf" })).toBeNull();
    expect(router.state.location.search).toBe("");
  });

  it("leaves a person where they went while the file was on its way", async () => {
    const store = serveSlowly("slow.pdf");
    const { user, router } = await addPdfs(pdf("slow.pdf"));
    await answer(user, "synthetic");
    await user.click(read());
    await act(async () => {
      await router.navigate("/elsewhere");
    });
    store.release();
    await waitFor(() => {
      expect(store.calls()).toBe(1);
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    expect(router.state.location.pathname).toBe("/elsewhere");
    expect(router.state.location.search).toBe("");
  });

  it("stays with a document that a link opened while the file was on its way", async () => {
    const store = serveSlowly("other.pdf");
    const { user, router } = await addPdfs(pdf("slow.pdf"));
    await answer(user, "synthetic");
    await user.click(read());
    await card("slow.pdf");
    const other = "?document=0192b2b0-0000-7000-8000-000000000a09";
    await act(async () => {
      await router.navigate(`/upload${other}`);
    });
    expect(await card("other.pdf")).toBeVisible();
    store.release();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    expect(router.state.location.search).toBe(other);
    expect(await card("other.pdf")).toBeVisible();
    // A card of its own: nobody waited for this one to be read.
    expect(screen.queryByText("Reading is finished")).toBeNull();
  });

  it.each([
    ["stored", undefined],
    ["refused", 400],
  ])(
    "shows what came of a file that was %s while another document was on the page, on Add another file",
    async (_, refusal) => {
      const store = serveSlowly("slow.pdf", refusal);
      const { user, router } = await addPdfs(pdf("slow.pdf"));
      await answer(user, "synthetic");
      await user.click(read());
      await card("slow.pdf");
      await act(async () => {
        await router.navigate(
          "/upload?document=0192b2b0-0000-7000-8000-000000000a09",
        );
      });
      await screen.findByText("Read 1 page and 12 pieces of text");
      store.release();
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 100));
      });
      await user.click(
        screen.getByRole("button", { name: "Add another file" }),
      );
      if (refusal === undefined) {
        await waitFor(() => {
          expect(router.state.location.search).toBe(`?document=${SLOW_ID}`);
        });
        expect(await card("slow.pdf")).toBeVisible();
      } else {
        expect(await screen.findByText(/This PDF is protected/)).toBeVisible();
      }
    },
  );

  it("does not show a reason again that was read before another document was opened", async () => {
    serveSlowly("other.pdf", 400).release();
    const { user, router } = await addPdfs(pdf("po.pdf"));
    await answer(user, "synthetic");
    await user.click(read());
    expect(await screen.findByText(/This PDF is protected/)).toBeVisible();
    await act(async () => {
      await router.navigate(
        "/upload?document=0192b2b0-0000-7000-8000-000000000a09",
      );
    });
    await screen.findByText("Read 1 page and 12 pieces of text");
    await user.click(screen.getByRole("button", { name: "Add another file" }));
    await waitFor(() => {
      expect(read()).toBeVisible();
    });
    expect(screen.queryByText(/This PDF is protected/)).toBeNull();
  });

  it("does not disturb the demo that was started while the file was on its way", async () => {
    stubDemo();
    const showCard = holdCard();
    const openReview = holdDemo();
    const store = serveSlowly("slow.pdf");
    const { user, router } = await addPdfs(pdf("slow.pdf"));
    await answer(user, "synthetic");
    await user.click(read());
    await user.click(
      screen.getByRole("button", { name: "Use the demo purchase order" }),
    );
    showCard();
    store.release();
    expect(await card("po-boxed-so-0102.pdf")).toBeVisible();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    expect(router.state.location.search).toBe("");
    expect(screen.queryByRole("heading", { name: "slow.pdf" })).toBeNull();
    openReview();
    // Out of the demo, the file that was stored meanwhile is shown.
    await user.click(
      await screen.findByRole("button", { name: "Start again" }),
    );
    await user.click(
      await screen.findByRole("button", { name: "Leave the review" }),
    );
    expect(await card("slow.pdf")).toBeVisible();
    expect(router.state.location.search).toBe(`?document=${SLOW_ID}`);
  });

  it("leaves the stored file out of the form that Add another file brings back, so the next file is first", async () => {
    serveStore();
    const { user } = await addPdfs(pdf("first.pdf"), pdf("second.pdf"));
    await answer(user, "synthetic");
    await user.click(read());
    expect(
      await screen.findByText("Read 1 page and 12 pieces of text"),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Add another file" }));
    expect(
      await screen.findByRole("heading", { name: "Add documents" }),
    ).toBeVisible();
    expect(screen.getByText("second.pdf")).toBeVisible();
    expect(screen.queryByText("first.pdf")).toBeNull();
  });

  it("brings the form back on Add another file also while the address does not name the stored file yet", async () => {
    serveStore();
    const slow = held();
    let changes = 0;
    // The first load, the change to the stored document, the one after it.
    const view = upload(undefined, undefined, () =>
      ++changes === 2 ? slow.promise : null,
    );
    const { user, router } = await addTo(view, pdf("po.pdf"), pdf("next.pdf"));
    await answer(user, "synthetic");
    await user.click(read());
    expect(await card("po.pdf")).toBeVisible();
    const again = await screen.findByRole("button", {
      name: "Add another file",
    });
    expect(router.state.location.search).toBe("");
    await user.click(again);
    expect(await screen.findByText("next.pdf")).toBeVisible();
    expect(screen.queryByRole("heading", { name: "po.pdf" })).toBeNull();
    slow.release();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(read()).toBeVisible();
    expect(router.state.location.search).toBe("");
  });

  it("follows the document the server returns when the same file was already there", async () => {
    serveStore({ duplicate: true });
    const { user } = await addPdfs(pdf("again.pdf"));
    await answer(user, "synthetic");
    await user.click(read());
    expect(
      await screen.findByText("Read 1 page and 12 pieces of text"),
    ).toBeVisible();
    expect(await card("again.pdf")).toBeVisible();
  });

  it("words a refusal from its code, with the trace id and a button that copies it", async () => {
    refuse(400, {
      code: "VALIDATION_FAILED",
      details: [{ path: "document", message: "active_content" }],
    });
    const { user } = await addPdfs(pdf("script.pdf"));
    await answer(user, "synthetic");
    await user.click(read());
    const alert = await screen.findByRole("alert");
    expect(
      within(alert).getByText(
        "This PDF holds a script, a launch action or an attachment, so it was not stored.",
      ),
    ).toBeVisible();
    expect(within(alert).getByText("trace-doc-7")).toBeVisible();
    expect(
      within(alert).getByRole("button", { name: "Copy Trace ID" }),
    ).toBeVisible();
    expect(screen.queryByText("Read 1 page and 12 pieces of text")).toBeNull();
  });

  it.each([
    [
      "another file is added",
      (user: User) =>
        user.upload(screen.getByLabelText("Documents to upload"), pdf("b.pdf")),
    ],
    [
      "the file is taken out",
      (user: User) =>
        user.click(screen.getByRole("button", { name: "Remove po.pdf" })),
    ],
    [
      "the demo is opened and left again",
      async (user: User) => {
        await user.click(
          screen.getByRole("button", { name: "Use the demo purchase order" }),
        );
        for (const name of ["Start again", "Leave the review"]) {
          await user.click(await screen.findByRole("button", { name }));
        }
        await screen.findByRole("heading", { name: "Add documents" });
      },
    ],
  ])("takes the reason away when %s", async (_, act) => {
    stubDemo();
    refuse(400, {
      code: "VALIDATION_FAILED",
      details: [{ path: "document", message: "encrypted" }],
    });
    const { user } = await addPdfs(pdf("po.pdf"));
    await answer(user, "synthetic");
    await user.click(read());
    expect(await screen.findByText(/This PDF is protected/)).toBeVisible();
    await act(user);
    expect(screen.queryByText(/This PDF is protected/)).toBeNull();
  });

  it("words a 413 as too large, with no code in the answer, and a 429 as a limit", async () => {
    refuse(413, { code: "VALIDATION_FAILED", details: null });
    const { user } = await addPdfs(pdf("big.pdf"));
    await answer(user, "synthetic");
    await user.click(read());
    expect(
      await screen.findByText("This file is larger than 10 MB."),
    ).toBeVisible();
    refuse(429, {
      code: "RATE_LIMITED",
      details: [{ path: "document", message: "rate_limited" }],
    });
    await user.click(read());
    expect(
      await screen.findByText(
        "You have sent as many documents as are allowed for now. Try again later.",
      ),
    ).toBeVisible();
  });

  it("says the file could not be sent when the network fails, and sends again on Try again", async () => {
    server.use(http.post("*/api/v1/documents", () => HttpResponse.error()));
    const { user } = await addPdfs(pdf("offline.pdf"));
    await answer(user, "synthetic");
    await user.click(read());
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("The file could not be sent")).toBeVisible();
    expect(within(alert).getByText(/could not reach the server/)).toBeVisible();
    // The message goes with its button, so Read takes the focus and shows the work.
    const showCard = holdCard();
    const store = serveSlowly("offline.pdf");
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(read()).toHaveFocus();
    expect(read()).toHaveAttribute("data-progress", "working");
    showCard();
    store.release();
    expect(
      await screen.findByText("Read 1 page and 12 pieces of text"),
    ).toBeVisible();
  });

  it("says the file could not be sent for a 503, with the trace id and Try again", async () => {
    refuse(503, { code: "INTERNAL_ERROR", details: null });
    const { user } = await addPdfs(pdf("down.pdf"));
    await answer(user, "synthetic");
    await user.click(read());
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("The file could not be sent")).toBeVisible();
    expect(within(alert).getByText("trace-doc-7")).toBeVisible();
    serveStore();
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByText("Read 1 page and 12 pieces of text"),
    ).toBeVisible();
  });

  it("has no accessibility violations with the question on screen, and once the file is stored and read", async () => {
    serveStore();
    const { user, container } = await addPdfs(pdf("po.pdf"));
    expect(await axeViolations(container)).toEqual([]);
    await answer(user, "real");
    await user.click(read());
    await screen.findByText("Read 1 page and 12 pieces of text");
    expect(await axeViolations(container)).toEqual([]);
  }, 60_000);

  it("has no accessibility violations with a refusal on screen", async () => {
    refuse(400, {
      code: "VALIDATION_FAILED",
      details: [{ path: "document", message: "encrypted" }],
    });
    const { user, container } = await addPdfs(pdf("po.pdf"));
    await answer(user, "real");
    await user.click(read());
    await screen.findByRole("alert");
    expect(await axeViolations(container)).toEqual([]);
  }, 60_000);
});

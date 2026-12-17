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
import { must } from "@/test/must";
import { server } from "@/test/server";
import {
  answer,
  documentView,
  pdf,
  reduceMotion,
  serveStore,
  signInAsSupport,
  upload,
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
async function addPdfs(...files: File[]) {
  const user = userEvent.setup({ applyAccept: false });
  const view = upload();
  await user.upload(await screen.findByLabelText("Documents to upload"), files);
  await waitFor(() => {
    expect(screen.queryAllByRole("progressbar")).toHaveLength(0);
  });
  return { user, ...view };
}

const read = () => screen.getByRole("button", { name: "Read with Spark" });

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
    const { user } = await addPdfs(pdf("PO 4501 \u2013 Acme.pdf"));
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
    expect(
      screen.getByText(
        "PO 4501 \u2013 Acme.pdf, 13 B, fingerprint a1b2c3d4e5f6",
      ),
    ).toBeVisible();
    expect(screen.getByText("Its fields come in the next step.")).toBeVisible();
    expect(seen).toHaveLength(1);
    const request = must(seen[0]);
    expect(request.headers.get("Content-Type")).toBe("application/pdf");
    expect(request.headers.get("X-File-Name")).toBe(
      encodeURIComponent("PO 4501 \u2013 Acme.pdf"),
    );
    expect(request.headers.get("X-File-Name")).not.toContain("\u2013");
    expect(request.headers.get("X-Synthetic-Attested")).toBe("true");
    expect(request.bytes).toBe(13);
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
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Reading your document" }),
      ).toHaveFocus();
    });
    // The heading keeps focus while the card fills in with what was read.
    expect(
      await screen.findByText("Read 1 page and 12 pieces of text"),
    ).toBeVisible();
    expect(
      screen.getByRole("heading", { name: "Reading your document" }),
    ).toHaveFocus();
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
    expect(
      await screen.findByRole("heading", { name: "Reading your document" }),
    ).not.toHaveFocus();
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

  it("shows the sending state while the file is on its way, and keeps Read off", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    server.use(
      http.get("*/api/v1/documents/:id", () =>
        HttpResponse.json({ data: documentView({ name: "slow.pdf" }) }),
      ),
      http.post("*/api/v1/documents", async () => {
        calls += 1;
        await gate;
        return HttpResponse.json(
          {
            data: {
              ...documentView({ name: "slow.pdf", status: "UPLOADED" }),
              id: "0192b2b0-0000-7000-8000-000000000a02",
              duplicate: false,
            },
          },
          { status: 202 },
        );
      }),
    );
    const { user } = await addPdfs(pdf("slow.pdf"));
    await answer(user, "synthetic");
    await user.click(read());
    expect(
      await screen.findByText("Sending slow.pdf to be stored"),
    ).toBeVisible();
    expect(read()).toBeDisabled();
    release();
    expect(
      await screen.findByText("Read 1 page and 12 pieces of text"),
    ).toBeVisible();
    expect(calls).toBe(1);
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

  it("follows the document the server returns when the same file was already there", async () => {
    serveStore({ duplicate: true });
    const { user } = await addPdfs(pdf("again.pdf"));
    await answer(user, "synthetic");
    await user.click(read());
    expect(
      await screen.findByText("Read 1 page and 12 pieces of text"),
    ).toBeVisible();
    expect(
      screen.getByText("again.pdf, 13 B, fingerprint a1b2c3d4e5f6"),
    ).toBeVisible();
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
    serveStore();
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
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

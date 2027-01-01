import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it, vi } from "vitest";
import { adoptSession } from "@/lib/api/adopt-session";
import {
  getDocumentsPagesQueryKey,
  useDocumentsPages,
} from "@/lib/api/generated/endpoints/documents/documents";
import { queryClient } from "@/lib/query";
import { axeViolations } from "@/test/axe";
import { fakePdf } from "@/test/fakePdfjs";
import { sessionFor } from "@/test/fixtures";
import { server } from "@/test/server";
import {
  reduceMotion,
  serveFile,
  servePages,
  signInAsSupport,
  STORED_ID,
} from "../uploadHarness";
import {
  canvas,
  drawn,
  loadPageViewWords,
  mountView,
  outlines,
  pageRenders,
  sheet,
} from "./pageViewHarness";
import { pdfjsModule } from "./pdfjsModule";

loadPageViewWords();

const tryAgain = () => screen.queryByRole("button", { name: "Try again" });

/** Hears of the pages as the view does, and says when they could not be had again. */
function Neighbour() {
  return useDocumentsPages(STORED_ID).isError ? <p>They did not come</p> : null;
}

describe("when the page cannot be drawn", () => {
  it("removes the canvas when a render fails, says why, and draws again on Try again", async () => {
    fakePdf.renderError = new Error("the page broke");
    const view = mountView();
    expect(
      await screen.findByText("This page could not be drawn"),
    ).toBeVisible();
    expect(document.querySelector("canvas")).toBeNull();
    expect(outlines()).toHaveLength(0);
    expect(
      screen.getByText("This browser could not draw this page."),
    ).toBeVisible();
    expect(screen.queryByText("Something went wrong.")).toBeNull();
    expect(
      screen.getByText("An error inside your browser has no trace ID."),
    ).toBeVisible();
    expect(await axeViolations(view.container)).toEqual([]);

    fakePdf.renderError = undefined;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await drawn();
    // The kept bytes were opened again, not downloaded again.
    expect(fakePdf.getDocument).toHaveBeenCalledTimes(2);
    expect(canvas()).toBeInTheDocument();
    expect(screen.queryByText("This page could not be drawn")).toBeNull();
  });

  it("shows the trace id of a failed download, with a copy button, and downloads again on Try again", async () => {
    const first = serveFile({
      status: 500,
      code: "INTERNAL_ERROR",
      traceId: "trace-file-500",
    });
    mountView();
    expect(
      await screen.findByText("This page could not be drawn"),
    ).toBeVisible();
    expect(
      screen.getByText(
        "The server had a problem. Try again, and quote the trace ID if it continues.",
      ),
    ).toBeVisible();
    expect(screen.getByText("trace-file-500")).toBeVisible();
    expect(
      screen.getByRole("button", { name: /copy trace id/i }),
    ).toBeVisible();
    expect(
      screen.queryByText("An error inside your browser has no trace ID."),
    ).toBeNull();
    expect(document.querySelector("canvas")).toBeNull();
    expect(fakePdf.getDocument).not.toHaveBeenCalled();

    serveFile();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await drawn();
    expect(first.count).toBe(1);
  });

  it("says so when its pages could not be had, and asks for them again and not for the file", async () => {
    const file = serveFile();
    server.use(
      http.get("*/api/v1/documents/:id/pages", () =>
        HttpResponse.json(
          {
            error: {
              code: "INTERNAL_ERROR",
              message: "server words",
              details: [],
              traceId: "trace-pages-500",
            },
          },
          { status: 500 },
        ),
      ),
    );
    mountView();
    expect(await screen.findByText("trace-pages-500")).toBeVisible();
    expect(screen.getByText("This page could not be drawn")).toBeVisible();

    servePages([{ segments: [] }]);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await drawn();
    expect(file.count).toBe(1);
  });

  it("keeps the page that is drawn when its pages are asked for again and that fails", async () => {
    const { client } = mountView();
    await drawn();
    render(
      <QueryClientProvider client={client}>
        <Neighbour />
      </QueryClientProvider>,
    );
    const standing = canvas();
    server.use(
      http.get("*/api/v1/documents/:id/pages", () =>
        HttpResponse.json(
          {
            error: {
              code: "INTERNAL_ERROR",
              message: "server words",
              details: [],
              traceId: "trace-pages-again",
            },
          },
          { status: 500 },
        ),
      ),
    );
    const queryKey = getDocumentsPagesQueryKey(STORED_ID);
    await act(() => client.refetchQueries({ queryKey }));
    expect(await screen.findByText("They did not come")).toBeVisible();
    expect(canvas()).toBe(standing);
    expect(sheet()).toHaveAttribute("data-drawn", "true");
    expect(screen.queryByText("This page could not be drawn")).toBeNull();
  });

  it("says this browser could not open a file pdf.js refuses, with no trace id, and opens the kept bytes again on Try again", async () => {
    fakePdf.openError = new Error("Invalid PDF structure");
    mountView();
    expect(
      await screen.findByText("This browser could not open this file."),
    ).toBeVisible();
    expect(screen.queryByText("Something went wrong.")).toBeNull();
    expect(
      screen.getByText("An error inside your browser has no trace ID."),
    ).toBeVisible();
    expect(document.querySelector("canvas")).toBeNull();

    fakePdf.openError = undefined;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await drawn();
    expect(fakePdf.getDocument).toHaveBeenCalledTimes(2);
  });

  it("fetches the pdf.js chunk again on Try again when it failed to load, and says the viewer could not be loaded", async () => {
    const load = vi.spyOn(pdfjsModule, "load");
    load.mockRejectedValueOnce(new Error("Failed to fetch module"));
    mountView();
    expect(
      await screen.findByText(
        "The page viewer could not be loaded. Check your connection.",
      ),
    ).toBeVisible();
    expect(screen.queryByText("Something went wrong.")).toBeNull();
    expect(
      screen.getByText("An error inside your browser has no trace ID."),
    ).toBeVisible();
    expect(document.querySelector("canvas")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await drawn();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("keeps focus in the view when Try again removes its button after a failed drawing", async () => {
    fakePdf.renderError = new Error("the page broke");
    mountView();
    await screen.findByText("This page could not be drawn");
    const region = screen.getByRole("region", { name: /po\.pdf/u });
    fakePdf.renderError = undefined;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await drawn();
    expect(region).toHaveFocus();
  });

  it("keeps focus in the view when Try again removes its button after a failed download", async () => {
    serveFile({ status: 500, code: "INTERNAL_ERROR", traceId: "trace-focus" });
    mountView();
    await screen.findByText("This page could not be drawn");
    const region = screen.getByRole("region", { name: /po\.pdf/u });
    serveFile();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await drawn();
    expect(region).toHaveFocus();
  });

  it("tells a role that may not see prices so, with no Try again, and never loads pdf.js", async () => {
    const load = vi.spyOn(pdfjsModule, "load");
    serveFile({ status: 403, code: "FORBIDDEN" });
    const view = mountView();
    expect(await screen.findByText("You cannot see this file")).toBeVisible();
    expect(
      screen.getByText(
        "Your role cannot see this file because it carries prices.",
      ),
    ).toBeVisible();
    expect(tryAgain()).toBeNull();
    expect(
      screen.queryByText("An error inside your browser has no trace ID."),
    ).toBeNull();
    expect(document.querySelector("canvas")).toBeNull();
    expect(load).not.toHaveBeenCalled();
    expect(fakePdf.getDocument).not.toHaveBeenCalled();
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("says a file that is not found is not found, with its trace id and no Try again", async () => {
    const load = vi.spyOn(pdfjsModule, "load");
    serveFile({ status: 404, code: "NOT_FOUND", traceId: "trace-file-404" });
    mountView();
    expect(await screen.findByText("This file was not found")).toBeVisible();
    expect(screen.getByText("trace-file-404")).toBeVisible();
    expect(
      screen.queryByText("An error inside your browser has no trace ID."),
    ).toBeNull();
    expect(tryAgain()).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });

  it("refuses an answer that is not a PDF, such as a proxy's page, and says it is the app's contract", async () => {
    serveFile({ type: "text/html" });
    mountView();
    expect(
      await screen.findByText("This page could not be drawn"),
    ).toBeVisible();
    expect(
      screen.getByText(
        "The server sent an answer this version of the app does not understand.",
      ),
    ).toBeVisible();
    expect(fakePdf.getDocument).not.toHaveBeenCalled();
  });
});

describe("leaving, and changing page", () => {
  it("destroys the loading task once, and cancels a render in progress, when the view goes", async () => {
    fakePdf.holdRenders = true;
    const view = mountView();
    await waitFor(() => {
      expect(fakePdf.renders).toHaveLength(1);
    });
    view.unmount();
    const [task] = fakePdf.tasks;
    expect(task?.destroy).toHaveBeenCalledTimes(1);
    expect(fakePdf.renders[0]?.cancel).toHaveBeenCalledTimes(1);
  });

  it("cancels the last render on a page change, and shows no outline until the new page is drawn", async () => {
    fakePdf.pages = [
      { width: 595.28, height: 841.89 },
      { width: 612, height: 792 },
    ];
    servePages([
      { segments: [{ box: [0.1, 0.1, 0.2, 0.02] }] },
      {
        widthPt: 612,
        heightPt: 792,
        segments: [
          { box: [0.1, 0.1, 0.2, 0.02] },
          { box: [0.1, 0.2, 0.2, 0.02] },
        ],
      },
    ]);
    mountView();
    await drawn();
    expect(outlines()).toHaveLength(1);

    fakePdf.holdRenders = true;
    await userEvent.click(screen.getByRole("button", { name: "Next page" }));
    // At once: not one render later.
    expect(outlines()).toHaveLength(0);
    expect(sheet()).toHaveAttribute("data-drawn", "false");
    expect(sheet().style.aspectRatio).toBe("612 / 792");
    await waitFor(() => {
      expect(pageRenders()).toHaveLength(2);
    });
    await userEvent.click(
      screen.getByRole("button", { name: "Previous page" }),
    );
    // Page 2's drawing was still going: it is cancelled, and page 1 is drawn again.
    expect(pageRenders()[1]?.cancel).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(pageRenders()).toHaveLength(3);
    });
    expect(outlines()).toHaveLength(0);
    pageRenders()[2]?.finish();
    await drawn();
    expect(outlines()).toHaveLength(1);
    expect(fakePdf.renders.every((r) => !r.onDestroyedDocument)).toBe(true);
  });

  it("ignores a cancelled render that still ends as if it had finished", async () => {
    fakePdf.pages = [
      { width: 595.28, height: 841.89 },
      { width: 595.28, height: 841.89 },
    ];
    servePages([
      { segments: [{ box: [0.1, 0.1, 0.2, 0.02] }] },
      {
        segments: [
          { box: [0.5, 0.5, 0.2, 0.02] },
          { box: [0.5, 0.6, 0.2, 0.02] },
        ],
      },
    ]);
    fakePdf.holdRenders = true;
    // A real cancel can lose the race: the drawing completes after it was asked to stop.
    fakePdf.cancelRejects = false;
    mountView();
    await waitFor(() => {
      expect(fakePdf.renders).toHaveLength(1);
    });
    await userEvent.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() => {
      expect(fakePdf.renders).toHaveLength(2);
    });
    expect(fakePdf.renders[0]?.cancel).toHaveBeenCalledTimes(1);
    act(() => {
      fakePdf.renders[0]?.finish();
    });
    // The late end must not clean up a page, or mark one drawn, for a page that left.
    await act(async () => {
      await Promise.resolve();
    });
    expect(fakePdf.cleanups).toBe(0);
    expect(sheet()).toHaveAttribute("data-drawn", "false");
    expect(outlines()).toHaveLength(0);
    fakePdf.renders[1]?.finish();
    await drawn();
    expect(outlines()).toHaveLength(2);
  });
});

describe("when another person is given the tab", () => {
  it("removes the drawn page at once, destroys the document, and asks for the file again", async () => {
    signInAsSupport();
    let asked = 0;
    let release: () => void = () => undefined;
    const second = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get("*/api/v1/documents/:id/file", async () => {
        asked += 1;
        if (asked > 1) await second;
        return new HttpResponse(new TextEncoder().encode("%PDF-1.7 demo"), {
          headers: { "Content-Type": "application/pdf" },
        });
      }),
    );
    mountView({ client: queryClient });
    await drawn();
    expect(outlines()).toHaveLength(3);
    const [first] = fakePdf.tasks;

    act(() => {
      adoptSession(sessionFor("FINANCE"));
    });
    await waitFor(() => {
      expect(outlines()).toHaveLength(0);
    });
    expect(document.querySelector('[data-drawn="true"]')).toBeNull();
    expect(first?.destroy).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(asked).toBe(2);
    });

    release();
    await drawn();
    expect(fakePdf.tasks).toHaveLength(2);
    // Nothing was ever drawn from the earlier person's document once it was gone.
    expect(fakePdf.renders.every((r) => !r.onDestroyedDocument)).toBe(true);
    queryClient.clear();
  });
});

describe("motion", () => {
  it("fades the drawn page in, and not for a person who asked for less motion", async () => {
    mountView();
    await drawn();
    expect(canvas()).toHaveAttribute("data-fade", "true");
  });

  it("does not fade under reduced motion", async () => {
    reduceMotion();
    mountView();
    await drawn();
    expect(canvas()).toHaveAttribute("data-fade", "false");
  });
});

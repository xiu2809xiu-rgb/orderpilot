import { screen, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakePdf, fakePdfjsModule } from "@/test/fakePdfjs";
import { FakeResizeObserver } from "@/test/fakeResizeObserver";
import { server } from "@/test/server";
import { axeViolations } from "@/test/axe";
import { servePages, STORED_ID } from "../uploadHarness";
import { PDF_OPTIONS } from "./pdfjs";
import {
  canvas,
  drawn,
  letCanvasesCopy,
  loadPageViewWords,
  mountView,
  outlines,
  sheet,
} from "./pageViewHarness";
import { pdfjsModule, type PdfJs } from "./pdfjsModule";
import { documentFileKey } from "./useDocumentFile";

loadPageViewWords();

describe("drawing a stored document's page", () => {
  it("gives pdf.js exactly the options constant, with a copy of the bytes as data, never a URL", async () => {
    const { client } = mountView();
    await drawn();
    expect(fakePdf.getDocument).toHaveBeenCalledTimes(1);
    const [options] = fakePdf.getDocument.mock.calls[0] ?? [];
    expect(options).toEqual({
      ...PDF_OPTIONS,
      data: expect.any(Uint8Array) as unknown,
    });
    expect(options).not.toHaveProperty("url");
    const data = (options as { data: Uint8Array }).data;
    expect(new TextDecoder().decode(data)).toBe("%PDF-1.7 demo");
    // pdf.js detaches the buffer it is given: the query's own bytes must be left whole.
    const kept = client.getQueryData<ArrayBuffer>(documentFileKey(STORED_ID));
    expect(kept).toBeInstanceOf(ArrayBuffer);
    expect(data.buffer).not.toBe(kept);
    expect(kept?.byteLength).toBe(13);
  });

  it("drops the downloaded bytes once nothing shows them, because a file with prices is not kept", async () => {
    const { client, unmount } = mountView();
    await drawn();
    expect(client.getQueryData(documentFileKey(STORED_ID))).toBeDefined();
    unmount();
    // gcTime 0 removes the query on a zero-delay timer, not synchronously.
    await waitFor(() => {
      expect(client.getQueryData(documentFileKey(STORED_ID))).toBeUndefined();
    });
  });

  it("draws on the page's own canvas with annotations disabled", async () => {
    mountView();
    await drawn();
    const [render] = fakePdf.renders;
    expect(render?.canvas).toBe(canvas());
    expect(render?.annotationMode).toBe(fakePdfjsModule.AnnotationMode.DISABLE);
    expect(fakePdf.cleanups).toBe(1);
  });

  it("shows no outline and no word until the page is drawn, says so to a screen reader, and shows the outlines after", async () => {
    fakePdf.holdRenders = true;
    mountView();
    await waitFor(() => {
      expect(fakePdf.renders).toHaveLength(1);
    });
    expect(sheet()).toHaveAttribute("data-drawn", "false");
    expect(outlines()).toHaveLength(0);
    const words = screen.getByText("Drawing page 1");
    expect(words.closest('[role="status"]')).not.toBeNull();
    // Seen for a moment at every turn, they would flicker.
    expect(words).toHaveClass("sr-only");
    fakePdf.renders[0]?.finish();
    await drawn();
    expect(outlines()).toHaveLength(3);
    expect(screen.queryByText("Drawing page 1")).not.toBeInTheDocument();
  });

  it("puts each outline in percent of the page, on a layer that takes no pointer and is hidden from assistive technology", async () => {
    servePages([
      {
        segments: [{ box: [0.1, 0.25, 0.5, 0.04] }],
      },
    ]);
    mountView();
    await drawn();
    const [outline] = outlines();
    expect(outline?.style).toMatchObject({
      left: "10%",
      top: "25%",
      width: "50%",
      height: "4%",
    });
    const layer = outline?.parentElement;
    expect(layer).toHaveAttribute("aria-hidden", "true");
    expect(layer).toHaveClass("pointer-events-none");
  });

  it("marks a hidden outline with data-hidden and a rotated one with data-rotated, and a plain one with neither", async () => {
    servePages([
      {
        segments: [
          { box: [0.1, 0.1, 0.2, 0.02] },
          {
            box: [0.1, 0.2, 0.2, 0.02],
            flags: [{ flag: "hidden", reason: "white_text" }],
          },
          { box: [0.1, 0.3, 0.2, 0.02], flags: [{ flag: "rotated" }] },
        ],
      },
    ]);
    mountView();
    await drawn();
    const [plain, hidden, rotated] = outlines();
    expect(plain).not.toHaveAttribute("data-hidden");
    expect(plain).not.toHaveAttribute("data-rotated");
    expect(hidden).toHaveAttribute("data-hidden", "true");
    expect(rotated).toHaveAttribute("data-rotated", "true");
    expect(rotated).not.toHaveAttribute("data-hidden");
  });

  it("describes the canvas: its label names the page and the document, its description counts the pieces", async () => {
    servePages([
      {
        segments: [
          { box: [0.1, 0.1, 0.2, 0.02] },
          {
            box: [0.1, 0.2, 0.2, 0.02],
            flags: [{ flag: "hidden", reason: "tiny_text" }],
          },
        ],
      },
    ]);
    mountView();
    await drawn();
    const picture = screen.getByRole("img", { name: "Page 1 of po.pdf" });
    expect(picture).toBe(canvas());
    const description = document.getElementById(
      picture.getAttribute("aria-describedby") ?? "",
    );
    expect(description).toHaveTextContent(
      "2 pieces of text were found on this page by the server's checks. 1 of them is marked as possibly hidden.",
    );
  });

  it("has no accessibility violations once drawn", async () => {
    servePages([
      {
        segments: [
          { box: [0.1, 0.1, 0.2, 0.02] },
          {
            box: [0.1, 0.2, 0.2, 0.02],
            flags: [{ flag: "hidden", reason: "white_text" }],
          },
        ],
      },
    ]);
    const view = mountView();
    await drawn();
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("says so when a page has no text, and has no legend for it", async () => {
    servePages([{ segments: [] }]);
    mountView();
    await drawn();
    expect(screen.getByText("No text was found on this page.")).toBeVisible();
    expect(screen.queryByText("What the outlines mean")).toBeNull();
  });

  it("says a scanned page was read by the AI from its picture, that each box is approximate, and has no legend of the server's checks", async () => {
    servePages([
      {
        readBy: "MODEL",
        segments: [
          { box: [0.1, 0.1, 0.2, 0.02] },
          { box: [0.1, 0.2, 0.2, 0.02] },
        ],
      },
    ]);
    mountView();
    await drawn();
    const picture = screen.getByRole("img", { name: "Page 1 of po.pdf" });
    const description = document.getElementById(
      picture.getAttribute("aria-describedby") ?? "",
    );
    expect(description).toHaveTextContent(
      "The AI read 2 lines from the picture of this page, so each box is approximate.",
    );
    expect(screen.queryByText(/server's checks/)).toBeNull();
    expect(screen.queryByText("What the outlines mean")).toBeNull();
  });
});

describe("the page's size and sharpness", () => {
  /** Draws one page of this size at this ratio, and returns the canvas. */
  async function drawAt(
    page: { widthPt: number; heightPt: number },
    ratio: number,
    width = 480,
  ) {
    vi.stubGlobal("devicePixelRatio", ratio);
    fakePdf.pages = [{ width: page.widthPt, height: page.heightPt }];
    servePages([page]);
    mountView({ width });
    await drawn();
    return canvas();
  }

  it("draws at a ratio of 2 on a screen of 3", async () => {
    const sharp = await drawAt({ widthPt: 595.28, heightPt: 841.89 }, 3);
    expect(sharp.width).toBe(960);
    expect(sharp.height).toBe(1357);
  });

  it("draws a Letter page at its own size", async () => {
    const letter = await drawAt({ widthPt: 612, heightPt: 792 }, 2);
    expect(letter.width).toBe(960);
    expect(letter.height).toBe(1242);
  });

  it("draws at 1 when the screen's ratio is below 1", async () => {
    const small = await drawAt({ widthPt: 595.28, heightPt: 841.89 }, 0.5);
    expect(small.width).toBe(480);
    expect(small.height).toBe(678);
  });

  it("gives the box the page's shape while pdf.js is still being fetched, and keeps it when it arrives", async () => {
    let arrive: (module: PdfJs) => void = () => undefined;
    const fetched = new Promise<PdfJs>((resolve) => {
      arrive = resolve;
    });
    // The bytes are downloaded first, so the fetch of pdf.js starts only then.
    const load = vi
      .spyOn(pdfjsModule, "load")
      .mockImplementationOnce(() => fetched);
    servePages([{ widthPt: 612, heightPt: 792 }]);
    mountView();
    await waitFor(() => {
      expect(load).toHaveBeenCalled();
    });
    expect(sheet().style.aspectRatio).toBe("612 / 792");
    expect(sheet()).toHaveAttribute("data-drawn", "false");
    expect(fakePdf.getDocument).not.toHaveBeenCalled();
    arrive(await import("./pdfjs"));
    await drawn();
    expect(sheet().style.aspectRatio).toBe("612 / 792");
  });

  it("gives an A4 page and a Letter page each its own aspect ratio, while the page is being drawn", async () => {
    fakePdf.holdRenders = true;
    servePages([{ widthPt: 595.28, heightPt: 841.89 }]);
    const a4 = mountView();
    await waitFor(() => {
      expect(sheet().style.aspectRatio).toBe("595.28 / 841.89");
    });
    a4.unmount();
    servePages([{ widthPt: 612, heightPt: 792 }]);
    mountView();
    await waitFor(() => {
      expect(sheet().style.aspectRatio).toBe("612 / 792");
    });
  });

  it("keeps a very tall page under the longest side of a canvas", async () => {
    const tall = await drawAt({ widthPt: 200, heightPt: 12_000 }, 2);
    expect(tall.height).toBeLessThanOrEqual(16_384);
    expect(tall.width).toBeLessThan(960);
  });

  it("keeps a very wide page under the most pixels a canvas holds", async () => {
    const wide = await drawAt({ widthPt: 1000, heightPt: 1000 }, 2, 4000);
    expect(wide.width * wide.height).toBeLessThanOrEqual(16_777_216);
    expect(wide.width).toBeGreaterThan(4000);
  });

  it("does not draw before the box has a width", async () => {
    mountView({ width: null });
    await screen.findByText("Drawing page 1");
    expect(fakePdf.renders).toHaveLength(0);
    FakeResizeObserver.resize(480);
    await drawn();
  });
});

describe("drawing again when the width changes", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("draws again once the width has been still for 150 ms and moved 8 px, and not for less", async () => {
    letCanvasesCopy();
    mountView();
    await drawn();
    expect(fakePdf.renders).toHaveLength(1);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      FakeResizeObserver.resize(484);
      await vi.advanceTimersByTimeAsync(400);
      expect(fakePdf.renders).toHaveLength(1);
      FakeResizeObserver.resize(520);
      await vi.advanceTimersByTimeAsync(100);
      expect(fakePdf.renders).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(100);
    } finally {
      vi.useRealTimers();
    }
    await waitFor(() => {
      expect(canvas().width).toBe(520);
    });
    expect(fakePdf.renders).toHaveLength(2);
  });

  it("asks for the file only once however often the width changes", async () => {
    let asked = 0;
    server.use(
      http.get("*/api/v1/documents/:id/file", () => {
        asked += 1;
        return new HttpResponse(new TextEncoder().encode("%PDF-1.7 demo"), {
          headers: { "Content-Type": "application/pdf" },
        });
      }),
    );
    mountView();
    await drawn();
    FakeResizeObserver.resize(700);
    await waitFor(() => {
      expect(fakePdf.renders).toHaveLength(2);
    });
    expect(asked).toBe(1);
  });
});

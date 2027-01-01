import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { axeViolations } from "@/test/axe";
import { fakePdf } from "@/test/fakePdfjs";
import { FakeResizeObserver } from "@/test/fakeResizeObserver";
import { holdBack } from "@/test/holdBack";
import { serveFile, servePages } from "../uploadHarness";
import {
  canvas,
  drawn,
  frame,
  letCanvasesCopy,
  loadPageViewWords,
  mountView,
  outlines,
  pageRenders,
  sheet,
  smallRenders,
  WIDE,
  widthsAre,
} from "./pageViewHarness";
import { WIDTH_SETTLE_MS } from "./useStableWidth";

loadPageViewWords();

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const zoomIn = () => screen.getByRole("button", { name: "Zoom in" });
const zoomOut = () => screen.getByRole("button", { name: "Zoom out" });
/** How large the page stands, from the page and not from the buttons. */
const zoom = () => Number(sheet().style.getPropertyValue("--zoom"));

/** A document of this many pages, each with one piece of text. */
function pagesOf(count: number) {
  fakePdf.pages = Array.from({ length: count }, () => ({
    width: 595.28,
    height: 841.89,
  }));
  servePages(
    Array.from({ length: count }, () => ({
      segments: [{ box: [0.1, 0.1, 0.2, 0.02] as const }],
    })),
  );
}

describe("the zoom of a page", () => {
  it("makes the page larger in a frame of the page's own shape, which takes a tab stop and a name while it scrolls", async () => {
    const user = userEvent.setup();
    mountView();
    await drawn();
    expect(zoom()).toBe(1);
    expect(frame()).toHaveAttribute("data-zoomed", "false");
    expect(frame()).toHaveAttribute("tabindex", "-1");
    expect(frame()).not.toHaveAttribute("role");

    await user.click(zoomIn());
    expect(zoom()).toBe(1.5);
    expect(frame().style.aspectRatio).toBe("595.28 / 841.89");
    const region = screen.getByRole("region", { name: "Page 1" });
    expect(region).toBe(frame());
    expect(region).toHaveAttribute("data-zoomed", "true");
    expect(region).toHaveAttribute("tabindex", "0");

    await user.click(zoomOut());
    expect(zoom()).toBe(1);
    expect(frame()).toHaveAttribute("tabindex", "-1");
    expect(frame()).not.toHaveAttribute("role");
    expect(frame()).not.toHaveAttribute("aria-label");
  });

  it("answers + - and 0 while the focus is in the viewer, and leaves them alone everywhere else", async () => {
    const user = userEvent.setup();
    mountView();
    await drawn();
    const elsewhere = document.createElement("input");
    document.body.append(elsewhere);
    elsewhere.focus();
    await user.keyboard("+=-0+");
    expect(elsewhere.value).toBe("+=-0+");
    expect(zoom()).toBe(1);

    // A press on the paper is enough to be in it.
    await user.click(canvas());
    expect(frame()).toHaveFocus();
    await user.keyboard("+");
    expect(zoom()).toBe(1.5);
    await user.keyboard("=");
    expect(zoom()).toBe(2);
    await user.keyboard("-");
    expect(zoom()).toBe(1.5);
    await user.keyboard("+++");
    expect(zoom()).toBe(4);
    await user.keyboard("0");
    expect(zoom()).toBe(1);
    // The focus never moved, though the frame no longer scrolls.
    expect(frame()).toHaveFocus();
    elsewhere.remove();
  });

  it("answers the keys with the focus on one of its buttons too", async () => {
    const user = userEvent.setup();
    mountView();
    await drawn();
    await user.click(zoomIn());
    await user.keyboard("+");
    expect(zoom()).toBe(2);
    expect(zoomIn()).toHaveFocus();
  });

  it("lets a person type its keys in a text that lies on the page", async () => {
    const user = userEvent.setup();
    mountView({ layer: () => <input aria-label="A note" /> });
    await drawn();
    const note = screen.getByRole("textbox", { name: "A note" });
    await user.type(note, "+1-0=");
    expect(note).toHaveValue("+1-0=");
    expect(zoom()).toBe(1);
  });

  it("keeps the browser from doing anything else with its keys, and with no others", async () => {
    mountView();
    await drawn();
    /** Whether the browser still does what it does with a key. */
    const goesOn = (key: string) => fireEvent.keyDown(frame(), { key });
    expect(["+", "=", "-", "0"].filter(goesOn)).toEqual([]);
    expect(["1", "ArrowDown", "Tab"].filter(goesOn)).toHaveLength(3);
  });

  it("leaves Ctrl with + - and 0 to the browser", async () => {
    const user = userEvent.setup();
    mountView();
    await drawn();
    // Halfway, so that each of the three would change it.
    await user.click(zoomIn());
    await user.click(canvas());
    for (const key of ["+", "-", "0"]) {
      await user.keyboard(`{Control>}${key}{/Control}`);
      expect(zoom()).toBe(1.5);
    }
  });

  it("keeps the drawing, and what lies on it, while the larger one is drawn, and draws it once however fast a person presses", async () => {
    letCanvasesCopy();
    mountView({ layer: () => <p data-testid="layer" /> });
    await drawn();
    fakePdf.holdRenders = true;
    // The two presses and the widths that follow lie within one wait, as the clock stands still.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fireEvent.click(zoomIn());
    act(() => {
      FakeResizeObserver.resize(720);
      vi.advanceTimersByTime(WIDTH_SETTLE_MS - 1);
    });
    fireEvent.click(zoomIn());
    act(() => {
      FakeResizeObserver.resize(960);
      vi.advanceTimersByTime(WIDTH_SETTLE_MS - 1);
    });
    expect(pageRenders()).toHaveLength(1);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    vi.useRealTimers();
    await waitFor(() => {
      expect(pageRenders()).toHaveLength(2);
    });
    expect(pageRenders()[1]?.width).toBeCloseTo(960);
    expect(pageRenders()[1]?.canvas).not.toBe(canvas());
    expect(sheet()).toHaveAttribute("data-drawn", "true");
    expect(canvas()).toHaveAttribute("data-drawn", "true");
    expect(canvas().width).toBe(480);
    expect(screen.getByTestId("layer")).toBeInTheDocument();
    expect(screen.queryByText("Drawing page 1")).toBeNull();
    pageRenders()[1]?.finish();
    await waitFor(() => {
      expect(canvas().width).toBe(960);
    });
  });

  it("stays when the page turns, and the new page starts at its top, as far to the side as before", async () => {
    pagesOf(2);
    const user = userEvent.setup();
    mountView();
    await drawn();
    await user.click(zoomIn());
    frame().scrollTop = 120;
    frame().scrollLeft = 30;
    await user.click(screen.getByRole("button", { name: "Next page" }));
    await screen.findByText("Page 2 of 2");
    expect(zoom()).toBe(1.5);
    expect([frame().scrollLeft, frame().scrollTop]).toEqual([30, 0]);
    expect(screen.getByRole("region", { name: "Page 2" })).toBeVisible();
  });

  it("works the same on a photo or a scan, which has one page and no small ones", async () => {
    const user = userEvent.setup();
    servePages([
      { segments: [{ box: [0.1, 0.1, 0.2, 0.02] }], readBy: "MODEL" },
    ]);
    serveFile({ type: "image/png" });
    mountView({ name: "scan.png", layer: () => <p data-testid="layer" /> });
    const picture = await screen.findByRole("img", {
      name: /^Page 1 of scan\.png/u,
    });
    expect(sheet()).toContainElement(picture);
    expect(sheet()).toHaveAttribute("data-drawn", "true");
    expect(screen.queryByText("Drawing page 1")).toBeNull();
    expect(screen.getByTestId("layer")).toBeInTheDocument();
    expect(
      screen.getByText(
        "The AI placed 1 line on this picture, so each box is approximate.",
      ),
    ).not.toHaveClass("sr-only");
    // A drag over the paper does not pick the picture up.
    expect(picture).toHaveAttribute("draggable", "false");
    await user.click(zoomIn());
    expect(zoom()).toBe(1.5);
    expect(screen.getByRole("region", { name: "Page 1" })).toContainElement(
      picture,
    );
    expect(screen.queryByRole("radiogroup")).toBeNull();
  });

  it("leaves the page its drawing, which is given back when the viewer goes", async () => {
    const user = userEvent.setup();
    const view = mountView();
    await drawn();
    const page = canvas();
    await user.click(zoomIn());
    expect([page.width, page.height]).toEqual([480, 678]);
    view.unmount();
    expect([page.width, page.height]).toEqual([0, 0]);
  });

  it("is not there while the page cannot be drawn, and its keys do nothing then", async () => {
    const user = userEvent.setup();
    fakePdf.renderError = new Error("the page broke");
    mountView();
    await screen.findByText("This page could not be drawn");
    expect(screen.queryByRole("group", { name: "Zoom" })).toBeNull();
    // No white page stands over the words that say why.
    expect(frame()).not.toBeVisible();
    fakePdf.renderError = undefined;
    screen.getByRole("button", { name: "Try again" }).focus();
    await user.keyboard("++{Enter}");
    await drawn();
    expect(frame()).toBeVisible();
    expect(zoom()).toBe(1);
    expect(screen.getByRole("group", { name: "Zoom" })).toBeVisible();
  });

  it("has no accessibility violations while the page is larger", async () => {
    pagesOf(3);
    const user = userEvent.setup();
    const view = mountView();
    await drawn();
    await user.click(zoomIn());
    expect(await axeViolations(view.container)).toEqual([]);
  });
});

describe("the place of a paper on its way", () => {
  const place = () => screen.getByRole("img", { name: /^Drawing page/u });
  /** Where room is kept for the small pages. */
  const room = () => ({
    beside: place().previousElementSibling !== null,
    under: place().nextElementSibling !== null,
  });

  it("is as tall as a page, and says which one is coming", () => {
    const view = mountView({ page: 3, total: 6 });
    expect(place()).toHaveAccessibleName("Drawing page 3");
    expect(place().style.aspectRatio).toBe("595.28 / 841.89");
    view.unmount();
  });

  it("is not read out: the cover of the page says the same as soon as its shape is known", () => {
    mountView({ total: 6 });
    expect(place()).toBeVisible();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("keeps room for the small pages where they will stand, and only when there will be some", () => {
    for (const [viewer, side] of [
      [WIDE, "beside"],
      [WIDE - 1, "under"],
    ] as const) {
      widthsAre({ viewer });
      for (const [total, some] of [
        [6, true],
        [2, true],
        [1, false],
        [undefined, false],
      ] as const) {
        const view = mountView({ total });
        expect(room()).toEqual({
          beside: some && side === "beside",
          under: some && side === "under",
        });
        view.unmount();
      }
    }
  });
});

/**
 * A frame of 400 by 600, as far down a window of 900 as it is said to stand, and
 * the page in it as large and as far scrolled as it is.
 */
function layOut({ top = 0, chosen }: { top?: number; chosen?: DOMRect } = {}) {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      const box = this.closest<HTMLElement>('[data-slot="page-frame"]');
      if (!box) return new DOMRect();
      if (box === this) return new DOMRect(0, top, 400, 600);
      if (this.dataset.selected) return chosen ?? new DOMRect();
      const times = Number(this.style.getPropertyValue("--zoom"));
      return new DOMRect(
        -box.scrollLeft,
        top - box.scrollTop,
        400 * times,
        600 * times,
      );
    },
  );
  vi.stubGlobal("innerHeight", 900);
}

/** What the screen was asked to bring into view, and how. */
function screenMoves() {
  const moves: unknown[] = [];
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(
    function (this: HTMLElement, how) {
      moves.push([this.dataset.slot, how]);
    },
  );
  return moves;
}

describe("what a person looks at while the page grows", () => {
  it("stays in the middle: the middle of the page at first, and then wherever they scrolled to", async () => {
    layOut();
    const user = userEvent.setup();
    mountView();
    await drawn();
    await user.click(zoomIn());
    // 600 by 900 in 400 by 600: half of what does not fit, each way.
    expect([frame().scrollLeft, frame().scrollTop]).toEqual([100, 150]);
    frame().scrollLeft = 200;
    frame().scrollTop = 0;
    await user.click(zoomIn());
    // The middle was (400, 300) of 600 by 900: two thirds across, one third down.
    expect(frame().scrollLeft).toBeCloseTo((2 / 3) * 800 - 200);
    expect(frame().scrollTop).toBeCloseTo((1 / 3) * 1200 - 300);
  });

  it("stays in the middle of what they see, when a part of the frame is under the window's foot", async () => {
    layOut({ top: 700 });
    const user = userEvent.setup();
    mountView();
    await drawn();
    frame().scrollTop = 200;
    await user.click(zoomIn());
    // They saw the first 200 of the frame, so 300 of the page's 600, which is now 450 of 900.
    expect(frame().scrollTop).toBeCloseTo(450 - 100);
  });

  it("is the chosen box when it is in view", async () => {
    layOut({ chosen: new DOMRect(300, 400, 40, 20) });
    const user = userEvent.setup();
    mountView({ layer: () => <span data-selected="true" /> });
    await drawn();
    await user.click(zoomIn());
    expect(frame().scrollLeft).toBeCloseTo((320 / 400) * 600 - 200);
    expect(frame().scrollTop).toBeCloseTo((410 / 600) * 900 - 300);
  });

  it("is brought back onto the screen with the frame, when the top of it had gone out over the edge", async () => {
    layOut({ top: -500 });
    const moves = screenMoves();
    const user = userEvent.setup();
    mountView();
    await drawn();
    expect(moves).toEqual([]);
    await user.click(zoomIn());
    expect(moves).toEqual([["page-frame", { block: "start" }]]);
  });

  it("stays where it is on the screen while the top of the frame is in sight", async () => {
    layOut();
    const moves = screenMoves();
    const user = userEvent.setup();
    mountView();
    await drawn();
    await user.click(zoomIn());
    await user.click(zoomOut());
    expect(moves).toEqual([]);
  });
});

describe("the small pages", () => {
  it("stand under the page where there is little room, and before it where there is more, in the order of the tab key too", async () => {
    pagesOf(3);
    const narrow = mountView();
    await drawn();
    const after = () =>
      frame().compareDocumentPosition(screen.getByRole("radiogroup")) &
      Node.DOCUMENT_POSITION_FOLLOWING;
    expect(after()).toBeTruthy();
    expect(screen.getByRole("radiogroup")).toHaveAttribute(
      "aria-orientation",
      "horizontal",
    );
    narrow.unmount();

    widthsAre({ viewer: WIDE });
    mountView();
    await drawn();
    expect(after()).toBeFalsy();
    expect(screen.getByRole("radiogroup")).toHaveAttribute(
      "aria-orientation",
      "vertical",
    );
  });

  it("bring the top of a tall page back when a person turns it beside them, and leave the screen alone under a finger", async () => {
    pagesOf(3);
    layOut({ top: -500 });
    const moves = screenMoves();
    const user = userEvent.setup();
    const narrow = mountView();
    await drawn();
    await user.click(screen.getByRole("radio", { name: "Page 3" }));
    await screen.findByText("Page 3 of 3");
    expect(moves).toEqual([]);
    narrow.unmount();

    widthsAre({ viewer: WIDE });
    mountView();
    await drawn();
    await user.click(screen.getByRole("radio", { name: "Page 3" }));
    await screen.findByText("Page 3 of 3");
    expect(moves).toEqual([["page-frame", { block: "start" }]]);
    await user.click(screen.getByRole("button", { name: "Previous page" }));
    await screen.findByText("Page 2 of 3");
    expect(moves).toHaveLength(2);
  });

  it("leave the screen alone when a field on another page turned it", async () => {
    pagesOf(3);
    layOut({ top: -500 });
    widthsAre({ viewer: WIDE });
    const moves = screenMoves();
    const view = mountView({ page: 1 });
    await drawn();
    view.turnTo(2);
    await screen.findByText("Page 2 of 3");
    expect(moves).toEqual([]);
  });

  it("turn the page, and the row of the page says so", async () => {
    pagesOf(3);
    const user = userEvent.setup();
    mountView();
    await drawn();
    await user.click(screen.getByRole("radio", { name: "Page 3" }));
    expect(await screen.findByText("Page 3 of 3")).toBeVisible();
    await waitFor(() => {
      expect(pageRenders().at(-1)?.pageNo).toBe(3);
    });
  });

  it("are said once, by the small page or the button that turned to them, and not again while they are drawn", async () => {
    pagesOf(4);
    const user = userEvent.setup();
    const press = (name: string) =>
      user.click(screen.getByRole("button", { name }));
    const choose = (page: number) =>
      user.click(screen.getByRole("radio", { name: `Page ${String(page)}` }));
    /** Which page it is, over the page, and whether that is read out by itself. */
    const row = (page: number) =>
      screen.findByText(`Page ${String(page)} of 4`).then((words) => ({
        role: words.getAttribute("role"),
        live: words.getAttribute("aria-live"),
      }));
    const aloud = { role: "status", live: null };
    const silent = { role: "status", live: "off" };
    mountView();
    await drawn();
    // What stands there from the start is no news.
    expect(await row(1)).toEqual(silent);
    fakePdf.holdRenders = true;
    await press("Next page");
    expect(await row(2)).toEqual(aloud);
    expect(
      (await screen.findByText("Drawing page 2")).closest('[role="status"]'),
    ).toBeNull();
    await choose(3);
    expect(await row(3)).toEqual(silent);
    await press("Next page");
    expect(await row(4)).toEqual(aloud);
    await press("Previous page");
    expect(await row(3)).toEqual(aloud);
  });

  it("are said by the first one's own place while it is on its way, as nothing else has said so", async () => {
    pagesOf(2);
    const release = holdBack("*/api/v1/documents/:id/file");
    fakePdf.holdRenders = true;
    mountView();
    const coming = () => screen.getByText("Drawing page 1");
    await screen.findByRole("radiogroup");
    expect(coming().closest('[role="status"]')).not.toBeNull();
    release();
    await waitFor(() => {
      expect(pageRenders()).toHaveLength(1);
    });
    expect(coming().closest('[role="status"]')).not.toBeNull();
    pageRenders()[0]?.finish();
    await drawn();
  });

  it("are said over the page when a field that somebody chose turned to them", async () => {
    pagesOf(3);
    const view = mountView({ page: 1 });
    await drawn();
    view.turnTo(2);
    expect(await screen.findByText("Page 2 of 3")).not.toHaveAttribute(
      "aria-live",
    );
  });

  it("are not there for one page", async () => {
    mountView();
    await drawn();
    expect(screen.queryByRole("radiogroup")).toBeNull();
  });

  it("are drawn after the page itself, which goes first", async () => {
    pagesOf(2);
    fakePdf.holdRenders = true;
    mountView();
    await waitFor(() => {
      expect(pageRenders()).toHaveLength(1);
    });
    expect(screen.getAllByRole("radio")).toHaveLength(2);
    expect(smallRenders()).toHaveLength(0);
    fakePdf.holdRenders = false;
    pageRenders()[0]?.finish();
    await waitFor(() => {
      expect(smallRenders().map((one) => one.pageNo)).toEqual([1, 2]);
    });
  });
});

describe("the words under the page", () => {
  const words = () => {
    const found = document.getElementById(
      canvas().getAttribute("aria-describedby") ?? "",
    );
    if (!found) throw new Error("the page has no description");
    return found;
  };

  it("keep the count of the pieces of text for somebody who cannot see the page", async () => {
    mountView();
    await drawn();
    expect(words()).toHaveTextContent(
      /^3 pieces of text were found on this page by the server's checks\.$/u,
    );
    expect(words()).toHaveClass("sr-only");
    expect(outlines()).toHaveLength(3);
  });

  it("say to everybody that a page has no text, or that a model placed its boxes", async () => {
    servePages([{ segments: [] }]);
    const empty = mountView();
    await drawn();
    expect(words()).toHaveTextContent("No text was found on this page.");
    expect(words()).not.toHaveClass("sr-only");
    empty.unmount();

    servePages([
      { readBy: "MODEL", segments: [{ box: [0.1, 0.1, 0.2, 0.02] }] },
    ]);
    mountView();
    await drawn();
    expect(words()).toHaveTextContent(
      "The AI read 1 line from the picture of this page, so each box is approximate.",
    );
    expect(words()).not.toHaveClass("sr-only");
  });
});

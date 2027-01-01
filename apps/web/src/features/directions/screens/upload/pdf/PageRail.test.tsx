import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { axeViolations } from "@/test/axe";
import { fakePdf } from "@/test/fakePdfjs";
import { held } from "@/test/held";
import { loadPageViewWords } from "./pageViewHarness";
import { PageRail } from "./PageRail";
import type { PaperPage, PdfReady } from "./paper";
import * as lib from "./pdfjs";

loadPageViewWords();

const pagesOf = (count: number): PaperPage[] =>
  Array.from({ length: count }, (_, index) => ({
    pageNo: index + 1,
    widthPt: 600,
    heightPt: 800,
  }));

async function opened(count: number): Promise<PdfReady> {
  fakePdf.pages = pagesOf(count).map(() => ({ width: 600, height: 800 }));
  const pdf = await lib.openDocument(new ArrayBuffer(4)).promise;
  return { status: "ready", pdf, lib };
}

function Stateful({
  count,
  start = 1,
  pdf,
  turned,
}: {
  count: number;
  start?: number;
  pdf?: PdfReady;
  turned?: (page: number) => void;
}) {
  const [page, setPage] = useState(start);
  return (
    <PageRail
      pages={pagesOf(count)}
      current={page}
      onPage={(next) => {
        turned?.(next);
        setPage(next);
      }}
      pdf={pdf}
      beside
    />
  );
}

const radio = (page: number) =>
  screen.getByRole("radio", { name: `Page ${String(page)}` });
const pictures = () =>
  screen.getAllByRole("radio").map((one) => one.querySelector("canvas"));
const drawnOnes = () =>
  pictures().flatMap((one, index) =>
    one?.getAttribute("data-drawn") === "true" ? [index + 1] : [],
  );

const settle = () =>
  act(async () => {
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
  });

describe("choosing a page by its small picture", () => {
  it("is one tab stop however many pages there are: the page on the screen", async () => {
    const user = userEvent.setup();
    render(
      <>
        <Stateful count={12} start={3} />
        <button type="button" aria-label="after" />
      </>,
    );
    expect(screen.getByRole("radiogroup", { name: "Pages" })).toBeVisible();
    expect(screen.getAllByRole("radio")).toHaveLength(12);
    expect(radio(3)).toBeChecked();
    await user.tab();
    expect(radio(3)).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "after" })).toHaveFocus();
  });

  it("turns the page on a press", async () => {
    const user = userEvent.setup();
    render(<Stateful count={4} />);
    await user.click(radio(4));
    expect(radio(4)).toBeChecked();
    expect(radio(1)).not.toBeChecked();
  });

  it("turns the page with the arrow keys, Home and End, and the focus goes along", async () => {
    const user = userEvent.setup();
    const turned: number[] = [];
    render(
      <Stateful
        count={5}
        turned={(page) => {
          turned.push(page);
        }}
      />,
    );
    await user.tab();
    await user.keyboard("{ArrowDown}{ArrowRight}");
    expect(radio(3)).toHaveFocus();
    expect(radio(3)).toBeChecked();
    await user.keyboard("{ArrowUp}{ArrowLeft}");
    expect(radio(1)).toHaveFocus();
    await user.keyboard("{End}");
    expect(radio(5)).toHaveFocus();
    await user.keyboard("{Home}");
    expect(radio(1)).toHaveFocus();
    expect(turned).toEqual([2, 3, 2, 1, 5, 1]);
  });

  it("stops at the first and at the last page instead of going round, and leaves other keys alone", async () => {
    const user = userEvent.setup();
    const turned = vi.fn();
    render(<Stateful count={2} turned={turned} />);
    await user.tab();
    await user.keyboard("{ArrowUp}{ArrowLeft}{Home}x");
    expect(turned).not.toHaveBeenCalled();
    expect(radio(1)).toHaveFocus();
    await user.keyboard("{End}");
    turned.mockClear();
    await user.keyboard("{ArrowDown}{ArrowRight}{End}");
    expect(turned).not.toHaveBeenCalled();
    expect(radio(2)).toHaveFocus();
  });

  it.each(["ctrlKey", "altKey", "metaKey"])(
    "leaves each of its keys to the browser while the %s is held: back, forward, or the ends of the page",
    (held) => {
      const turned = vi.fn();
      render(<Stateful count={5} start={3} turned={turned} />);
      const own = ["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft"];
      const goesOn = (key: string) =>
        fireEvent.keyDown(radio(3), { key, [held]: true });
      expect([...own, "Home", "End"].filter(goesOn)).toHaveLength(6);
      expect(turned).not.toHaveBeenCalled();
    },
  );

  it("keeps its keys from scrolling as well, at either end too, and no others", () => {
    render(<Stateful count={2} />);
    /** Whether the browser still does what it does with a key. */
    const goesOn = (key: string) => fireEvent.keyDown(radio(1), { key });
    const own = ["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft"];
    expect([...own, "Home", "End"].filter(goesOn)).toEqual([]);
    expect(["PageDown", " ", "Tab"].filter(goesOn)).toHaveLength(3);
  });

  it("gives each picture the shape of its own page, before it is drawn", () => {
    render(
      <PageRail
        pages={[
          { pageNo: 1, widthPt: 600, heightPt: 800 },
          { pageNo: 2, widthPt: 842, heightPt: 595 },
        ]}
        current={1}
        onPage={() => undefined}
        pdf={undefined}
        beside
      />,
    );
    expect(pictures().map((one) => one?.style.aspectRatio)).toEqual([
      "600 / 800",
      "842 / 595",
    ]);
  });

  it("has no accessibility violations", async () => {
    const { container } = render(<Stateful count={3} />);
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe("drawing the small pages", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("draws none before the page itself is on the screen", async () => {
    render(<Stateful count={3} />);
    await settle();
    expect(fakePdf.renders).toHaveLength(0);
    expect(drawnOnes()).toEqual([]);
  });

  it("draws one after another, each as small as it stands, and cleans up after each", async () => {
    vi.stubGlobal("devicePixelRatio", 2);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(56);
    fakePdf.holdRenders = true;
    render(<Stateful count={3} pdf={await opened(3)} />);
    await waitFor(() => {
      expect(fakePdf.renders).toHaveLength(1);
    });
    await settle();
    expect(fakePdf.renders).toHaveLength(1);
    // 56 CSS pixels at two device pixels each, and three by four.
    expect(fakePdf.renders[0]).toMatchObject({ pageNo: 1, width: 112 });
    expect(pictures()[0]).toMatchObject({ width: 112, height: 149 });
    fakePdf.renders[0]?.finish();
    await waitFor(() => {
      expect(fakePdf.renders).toHaveLength(2);
    });
    expect(drawnOnes()).toEqual([1]);
    expect(fakePdf.cleanups).toBe(1);
    fakePdf.renders[1]?.finish();
    await waitFor(() => {
      expect(fakePdf.renders).toHaveLength(3);
    });
    fakePdf.renders[2]?.finish();
    await waitFor(() => {
      expect(drawnOnes()).toEqual([1, 2, 3]);
    });
    expect(fakePdf.cleanups).toBe(3);
  });

  it("draws them anew for another document, and shows none of the one before until then", async () => {
    const first = await opened(2);
    const view = render(<Stateful count={2} pdf={first} />);
    await waitFor(() => {
      expect(drawnOnes()).toEqual([1, 2]);
    });
    fakePdf.holdRenders = true;
    view.rerender(<Stateful count={2} pdf={await opened(2)} />);
    await waitFor(() => {
      expect(fakePdf.renders).toHaveLength(3);
    });
    expect(drawnOnes()).toEqual([]);
    expect(pictures()[1]).toMatchObject({ width: 0, height: 0 });
    fakePdf.renders[2]?.finish();
    await waitFor(() => {
      expect(drawnOnes()).toEqual([1]);
    });
  });

  it("goes on after one that fails, which keeps its number and still turns the page", async () => {
    const user = userEvent.setup();
    fakePdf.holdRenders = true;
    render(<Stateful count={3} pdf={await opened(3)} />);
    await waitFor(() => {
      expect(fakePdf.renders).toHaveLength(1);
    });
    fakePdf.holdRenders = false;
    fakePdf.renders[0]?.fail(new Error("broken"));
    await waitFor(() => {
      expect(drawnOnes()).toEqual([2, 3]);
    });
    await user.click(radio(3));
    await user.click(radio(1));
    expect(radio(1)).toBeChecked();
    expect(radio(1)).toHaveTextContent("1");
  });

  it("stops when it goes: the one being drawn is cancelled, and no other begins", async () => {
    fakePdf.holdRenders = true;
    const view = render(<Stateful count={3} pdf={await opened(3)} />);
    await waitFor(() => {
      expect(fakePdf.renders).toHaveLength(1);
    });
    view.unmount();
    expect(fakePdf.renders[0]?.cancel).toHaveBeenCalledTimes(1);
    await settle();
    expect(fakePdf.renders).toHaveLength(1);
  });

  it("draws nothing when it went while the page was still being fetched", async () => {
    const ready = await opened(1);
    const wait = held();
    const fetch = ready.pdf.getPage.bind(ready.pdf);
    const getPage = vi
      .spyOn(ready.pdf, "getPage")
      .mockImplementation(async (page) => {
        await wait.promise;
        return fetch(page);
      });
    const view = render(<Stateful count={1} pdf={ready} />);
    await waitFor(() => {
      expect(getPage).toHaveBeenCalledWith(1);
    });
    view.unmount();
    wait.release();
    await settle();
    expect(fakePdf.renders).toHaveLength(0);
  });
});

/** An IntersectionObserver that reports what a test says has come into view. */
class Watcher {
  static readonly live = new Set<Watcher>();
  readonly #callback: IntersectionObserverCallback;
  readonly #targets = new Set<Element>();

  constructor(callback: IntersectionObserverCallback) {
    this.#callback = callback;
    Watcher.live.add(this);
  }

  observe(target: Element) {
    this.#targets.add(target);
  }

  disconnect() {
    this.#targets.clear();
    Watcher.live.delete(this);
  }

  /** The number of things still watched. */
  static get watched() {
    return [...Watcher.live].reduce((sum, one) => sum + one.#targets.size, 0);
  }

  static show(element: Element | null | undefined) {
    for (const one of [...Watcher.live]) {
      if (!element || !one.#targets.has(element)) continue;
      one.#callback(
        [
          { target: element, isIntersecting: true },
        ] as unknown as IntersectionObserverEntry[],
        one as unknown as IntersectionObserver,
      );
    }
  }
}

describe("a long document", () => {
  beforeEach(() => {
    Watcher.live.clear();
    vi.stubGlobal("IntersectionObserver", Watcher);
  });

  it("draws a small page only once it has come into view", async () => {
    render(<Stateful count={200} pdf={await opened(200)} />);
    await settle();
    expect(fakePdf.renders).toHaveLength(0);
    expect(Watcher.watched).toBe(200);
    act(() => {
      Watcher.show(pictures()[0]);
      Watcher.show(pictures()[1]);
    });
    await waitFor(() => {
      expect(drawnOnes()).toEqual([1, 2]);
    });
    await settle();
    expect(fakePdf.renders).toHaveLength(2);
    expect(Watcher.watched).toBe(198);
  });
});

describe("the page on the screen, in the rail", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** A rail 400 tall and 80 wide, 30 across the window and 200 down, whose pages are 100 apart both ways and 90 by 60, at the place it is scrolled to. */
  function layOut() {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function (this: HTMLElement) {
        const page = Number(this.dataset.page);
        const rail = this.closest('[role="radiogroup"]');
        if (!rail) return new DOMRect();
        if (rail === this) return new DOMRect(30, 200, 80, 400);
        return new DOMRect(
          30 + (page - 1) * 100 + 10 - rail.scrollLeft,
          200 + (page - 1) * 100 + 10 - rail.scrollTop,
          60,
          90,
        );
      },
    );
  }

  const at = (page: number, beside = true) => (
    <PageRail
      pages={pagesOf(9)}
      current={page}
      onPage={() => undefined}
      pdf={undefined}
      beside={beside}
    />
  );

  it("is brought into view by scrolling the rail alone when something else turned to it, both ways, with room for its edge", () => {
    layOut();
    const screenMoved = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
    const view = render(at(1));
    const rail = screen.getByRole("radiogroup");
    expect([rail.scrollLeft, rail.scrollTop]).toEqual([0, 0]);
    view.rerender(at(9));
    // Page 9 ends at 900 down and 870 across; the rail shows 400 and 80, less 4 for the edge.
    expect(rail.scrollTop).toBe(900 + 4 - 400);
    expect(rail.scrollLeft).toBe(870 + 4 - 80);
    view.rerender(at(1));
    expect(rail.scrollTop).toBe(10 - 4);
    expect(rail.scrollLeft).toBe(10 - 4);
    expect(screenMoved).not.toHaveBeenCalled();
  });

  it("is brought into view again when the rail changes sides, as a browser lets go of how far it was scrolled", () => {
    layOut();
    const view = render(at(9));
    const rail = screen.getByRole("radiogroup");
    rail.scrollTop = 0;
    rail.scrollLeft = 0;
    view.rerender(at(9, false));
    expect(rail.scrollLeft).toBe(870 + 4 - 80);
  });

  it("is brought onto the screen when a key turned to it, as far as it must be, for the focus has to be seen", async () => {
    const shown: unknown[] = [];
    vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(
      function (this: HTMLElement, how) {
        shown.push([this.dataset.page, how]);
      },
    );
    const focused = vi.spyOn(HTMLElement.prototype, "focus");
    const user = userEvent.setup();
    render(<Stateful count={9} />);
    await user.tab();
    await user.keyboard("{End}");
    expect(radio(9)).toHaveFocus();
    // The browser's own way to show the focus would put it in the middle.
    expect(focused).toHaveBeenLastCalledWith({ preventScroll: true });
    expect(shown).toEqual([["9", { block: "nearest" }]]);
    // A press is on the screen already.
    await user.click(radio(3));
    expect(shown).toHaveLength(1);
  });
});

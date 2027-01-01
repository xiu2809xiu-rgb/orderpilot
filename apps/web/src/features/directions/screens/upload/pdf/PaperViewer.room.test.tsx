import { act, fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakePdf } from "@/test/fakePdfjs";
import { FakeResizeObserver } from "@/test/fakeResizeObserver";
import { must } from "@/test/must";
import { servePages } from "../uploadHarness";
import {
  drawn,
  frame,
  loadPageViewWords,
  mountView,
  smallRenders,
  WIDE,
  widthsAre,
} from "./pageViewHarness";

loadPageViewWords();

afterEach(() => {
  vi.restoreAllMocks();
  document.getElementById("main")?.remove();
});

const press = (name: string) =>
  userEvent.click(screen.getByRole("button", { name }));
const radio = (page: number) =>
  screen.getByRole("radio", { name: `Page ${String(page)}` });

/** A document whose pages have these sizes, in points. */
function pagesAre(...sizes: readonly (readonly [number, number])[]) {
  fakePdf.pages = sizes.map(([width, height]) => ({ width, height }));
  servePages(
    sizes.map(([widthPt, heightPt]) => ({ widthPt, heightPt, segments: [] })),
  );
}

/** The app's page, which the shell gives its room. */
function appPageOf(height: number) {
  const main = document.createElement("main");
  main.id = "main";
  document.body.append(main);
  const tall = vi.spyOn(main, "clientHeight", "get").mockReturnValue(height);
  return { main, tall };
}

/** Every observer hears that something has another size. */
const sizesChange = () => {
  act(() => {
    FakeResizeObserver.resize(480);
  });
};

/**
 * Gives the page places and sizes. The app's page is on the screen from 100 to
 * 800, and the frame begins 150 down. At 100 % the page is as wide as the frame
 * and three times as tall, and the frame is as tall as the page, so that nothing
 * in it scrolls; larger, the frame is 600 tall and the page scrolls in it.
 */
function layOut({ from = 150, main = new DOMRect(0, 100, 900, 700) } = {}) {
  const stand = { width: 400, from, scrolled: () => 0 };
  const zoom = () =>
    Number(
      must(
        document.querySelector<HTMLElement>('[data-slot="page-sheet"]'),
      ).style.getPropertyValue("--zoom"),
    );
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      if (this.id === "main") return main;
      const box = this.closest<HTMLElement>('[data-slot="page-frame"]');
      if (!box) return new DOMRect();
      const top = stand.from - stand.scrolled();
      const { width } = stand;
      const whole = zoom() === 1;
      if (box === this)
        return new DOMRect(0, top, width, whole ? 3 * width : 600);
      if (whole) return new DOMRect(0, top, width, 3 * width);
      return new DOMRect(
        -box.scrollLeft,
        top - box.scrollTop,
        width * zoom(),
        3 * width * zoom(),
      );
    },
  );
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(
    function (this: HTMLElement) {
      return this.dataset.slot === "page-frame" ? stand.width : 0;
    },
  );
  return stand;
}

/** Scrolls the page in its frame, as a person does. */
function look(left: number, top: number) {
  frame().scrollLeft = left;
  frame().scrollTop = top;
  fireEvent.scroll(frame());
}
const scrolled = () => [frame().scrollLeft, frame().scrollTop].map(Math.round);

describe("the room that a viewer has", () => {
  it("is as tall as the app's page, whatever stands over and under that, and is measured again when it changes", async () => {
    const { tall } = appPageOf(832);
    mountView();
    await drawn();
    const viewer = must(frame().closest<HTMLElement>(".dx-viewer"));
    const written = () => viewer.style.getPropertyValue("--main-tall");
    expect(written()).toBe("832px");
    // The strip of open records has come.
    tall.mockReturnValue(782);
    sizesChange();
    expect(written()).toBe("782px");
  });

  it("keeps the small pages, drawn and with the focus, when they change from beside the page to under it and back", async () => {
    pagesAre([600, 800], [600, 800], [600, 800]);
    widthsAre({ viewer: WIDE });
    mountView();
    await drawn();
    await vi.waitFor(() => {
      expect(smallRenders()).toHaveLength(3);
    });
    const second = radio(2);
    await userEvent.click(second);
    expect(second).toHaveFocus();
    const rail = screen.getByRole("radiogroup");
    for (const [viewer, way] of [
      [WIDE - 1, "horizontal"],
      [WIDE, "vertical"],
    ] as const) {
      widthsAre({ viewer });
      sizesChange();
      expect(rail).toBeInTheDocument();
      expect(rail).toHaveAttribute("aria-orientation", way);
      expect(radio(2)).toBe(second);
      expect(second).toHaveFocus();
    }
    expect(smallRenders()).toHaveLength(3);
  });
});

describe("the room that a page has", () => {
  const place = () => must(frame().closest<HTMLElement>(".dx-paper-place"));
  const tallest = () => Number(place().style.getPropertyValue("--tallest"));

  it("is that of the tallest page, whichever is on the screen, and each page keeps its own shape", async () => {
    pagesAre([800, 600], [600, 800], [600, 600]);
    mountView();
    await drawn();
    expect(tallest()).toBeCloseTo(800 / 600);
    expect(frame().style.aspectRatio).toBe("800 / 600");
    await press("Next page");
    expect(tallest()).toBeCloseTo(800 / 600);
    expect(frame().style.aspectRatio).toBe("600 / 800");
  });

  it("is no more than twice its width for a page as long as a till roll, which has its full height only while it is shown", async () => {
    pagesAre([600, 800], [200, 3000]);
    mountView();
    await drawn();
    expect(tallest()).toBe(2);
    await press("Next page");
    expect(tallest()).toBe(2);
    expect(frame().style.aspectRatio).toBe("200 / 3000");
  });

  it("is its own when there is no other page to turn to", async () => {
    pagesAre([600, 800]);
    mountView();
    await drawn();
    expect(tallest()).toBe(0);
  });

  it("holds the words that say why a page could not be drawn, so that the small pages stay where they are", async () => {
    pagesAre([600, 800], [600, 800]);
    mountView();
    await drawn();
    fakePdf.renderError = new Error("the page broke");
    await press("Next page");
    const words = await screen.findByText("This page could not be drawn");
    expect(place()).toContainElement(words);
    expect(tallest()).toBeCloseTo(800 / 600);
    expect(frame()).not.toBeVisible();
  });
});

describe("a page at 100 %", () => {
  /** How tall the page in the frame is, and how much of that the frame shows. */
  const tall = (page: number, shown: number) => {
    vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(page);
    vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(shown);
  };

  it("takes a tab stop and a name where its frame really scrolls, and only there", async () => {
    tall(700, 699);
    mountView();
    await drawn();
    expect(frame()).toHaveAttribute("tabindex", "-1");
    expect(frame()).not.toHaveAttribute("role");
    tall(700, 560);
    sizesChange();
    expect(frame()).toHaveAttribute("data-zoomed", "false");
    expect(frame()).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("region", { name: "Page 1" })).toBe(frame());
    tall(560, 560);
    sizesChange();
    expect(frame()).toHaveAttribute("tabindex", "-1");
    expect(frame()).not.toHaveAttribute("aria-label");
  });
});

describe("what a person looks at when the page gets another width", () => {
  it("stays in the middle of the frame, and is there again when the width comes back", async () => {
    const stand = layOut();
    mountView();
    await drawn();
    await press("Zoom in");
    await press("Zoom in");
    // 800 by 2,400 in 400 by 600: the middle is (600, 1,500), three quarters across and five eighths down.
    look(400, 1200);
    stand.width = 300;
    sizesChange();
    // 600 by 1,800 in 300 by 600.
    expect(scrolled()).toEqual([300, 825]);
    // The scroll that this made is not a person's.
    fireEvent.scroll(frame());
    stand.width = 400;
    sizesChange();
    expect(scrolled()).toEqual([400, 1200]);
  });

  it("is what they scrolled to since, and not what the page was put right for", async () => {
    const stand = layOut();
    mountView();
    await drawn();
    await press("Zoom in");
    look(0, 0);
    look(200, 600);
    stand.width = 300;
    sizesChange();
    // (400, 900) of 600 by 1,800 was the middle: two thirds across, half down. The page is 450 by 1,350 now.
    expect(scrolled()).toEqual([150, 375]);
  });

  it("is not lost to a scroll that the browser makes before the new width is heard of", async () => {
    const stand = layOut();
    mountView();
    await drawn();
    await press("Zoom in");
    look(200, 600);
    stand.width = 300;
    look(150, 600);
    sizesChange();
    expect(scrolled()).toEqual([150, 375]);
  });
});

describe("what a person looks at when they go back to the whole page", () => {
  /** A page at 200 %, 2,400 tall in a frame of 600, scrolled so far down. */
  async function enlarged(top: number) {
    const { main } = appPageOf(700);
    const stand = layOut();
    stand.scrolled = () => main.scrollTop;
    mountView();
    await drawn();
    await press("Zoom in");
    await press("Zoom in");
    look(0, top);
    return main;
  }

  it("comes into sight with the app's page, as nothing scrolls in the frame any more", async () => {
    const main = await enlarged(1800);
    await press("Zoom 200%, back to 100%");
    // Seven eighths down a page that is 1,200 tall and begins at 150 is 1,200: the middle of the screen is 450.
    expect(main.scrollTop).toBe(1200 - 450);
  });

  it("leaves the app's page alone when it is in sight", async () => {
    const main = await enlarged(600);
    await press("Zoom 200%, back to 100%");
    // Three eighths down is 600: under the middle of the screen, and well above its foot.
    expect(main.scrollTop).toBe(0);
  });
});

describe("the app's bar and the strip of open records", () => {
  it("hide the top of a frame that the window still has: it is brought back from under them", async () => {
    appPageOf(700);
    const stand = layOut({ from: 100 });
    const moves = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
    mountView();
    await drawn();
    await press("Zoom in");
    expect(moves).not.toHaveBeenCalled();
    stand.from = 99;
    await press("Zoom in");
    expect(moves).toHaveBeenCalledExactlyOnceWith({ block: "start" });
  });
});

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
  pageRenders,
  sheet,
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

/** Only those that watch this one hear of it. */
const sizeChanges = (element: Element) => {
  act(() => {
    FakeResizeObserver.resizeOnly(element, 480);
  });
};

/**
 * Gives the page places and sizes. The app's page is on the screen from 100 to
 * 800, and the frame begins 150 down. At 100 % the page is as wide as the frame
 * and three times as tall, and the frame is as tall as the page, so that nothing
 * in it scrolls; larger, the frame is 600 tall and the page scrolls in it, as
 * far as its edges. What is hidden has no place and no size.
 */
function layOut({ from = 150 } = {}) {
  const stand = {
    width: 400,
    tall: 600,
    ratio: 3,
    from,
    scrolled: () => 0,
    main: new DOMRect(0, 100, 900, 700),
  };
  const zoom = () =>
    Number(
      must(
        document.querySelector<HTMLElement>('[data-slot="page-sheet"]'),
      ).style.getPropertyValue("--zoom"),
    );
  const isHidden = (element: Element) => element.closest("[hidden]") !== null;
  const isFrame = (element: Element) =>
    element.matches('[data-slot="page-frame"]') && !isHidden(element);
  const across = () => stand.width * zoom();
  const down = () => stand.ratio * across();
  const shown = () => (zoom() === 1 ? down() : stand.tall);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      if (this.id === "main") return stand.main;
      const box = this.closest<HTMLElement>('[data-slot="page-frame"]');
      if (!box || isHidden(box)) return new DOMRect();
      const top = stand.from - stand.scrolled();
      return box === this
        ? new DOMRect(0, top, stand.width, shown())
        : new DOMRect(-box.scrollLeft, top - box.scrollTop, across(), down());
    },
  );
  for (const [size, of] of [
    ["offsetWidth", () => stand.width],
    ["offsetHeight", shown],
  ] as const) {
    vi.spyOn(HTMLElement.prototype, size, "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return isFrame(this) ? of() : 0;
    });
  }
  for (const [size, of] of [
    ["scrollHeight", down],
    ["clientHeight", shown],
  ] as const) {
    vi.spyOn(Element.prototype, size, "get").mockImplementation(function (
      this: Element,
    ) {
      return isFrame(this) ? of() : 0;
    });
  }
  for (const [side, room] of [
    ["scrollLeft", () => across() - stand.width],
    ["scrollTop", () => down() - shown()],
  ] as const) {
    const at = new WeakMap<Element, number>();
    const stop = (element: Element, to: number) => {
      const now = Math.max(0, isFrame(element) ? Math.min(to, room()) : to);
      at.set(element, now);
      return now;
    };
    vi.spyOn(Element.prototype, side, "get").mockImplementation(function (
      this: Element,
    ) {
      return stop(this, at.get(this) ?? 0);
    });
    vi.spyOn(Element.prototype, side, "set").mockImplementation(function (
      this: Element,
      to: number,
    ) {
      stop(this, to);
    });
  }
  return stand;
}

/** Scrolls the page in its frame, as a person does. */
function look(left: number, top: number) {
  frame().scrollLeft = left;
  frame().scrollTop = top;
  fireEvent.scroll(frame());
}
const scrolled = () => [frame().scrollLeft, frame().scrollTop].map(Math.round);

/** Puts the box of a chosen field on the page. */
function choose(place: () => DOMRect) {
  const box = document.createElement("div");
  box.dataset.selected = "true";
  box.getBoundingClientRect = place;
  must(frame().querySelector('[data-slot="page-sheet"]')).append(box);
}

describe("the room that a viewer has", () => {
  it("is as tall as the app's page, whatever stands over and under that, and is measured again when it changes", async () => {
    const { main, tall } = appPageOf(832);
    mountView();
    await drawn();
    const viewer = must(frame().closest<HTMLElement>(".dx-viewer"));
    const written = () => viewer.style.getPropertyValue("--main-tall");
    expect(written()).toBe("832px");
    // The strip of open records has come.
    tall.mockReturnValue(782);
    sizeChanges(main);
    expect(written()).toBe("782px");
  });

  it("is known before the browser says anything, so that nothing moves once it is on the screen", async () => {
    pagesAre([600, 800], [600, 800]);
    appPageOf(832);
    widthsAre({ viewer: WIDE });
    mountView({ width: null });
    expect(await screen.findByRole("radiogroup")).toHaveAttribute(
      "aria-orientation",
      "vertical",
    );
    const viewer = must(frame().closest<HTMLElement>(".dx-viewer"));
    expect(viewer.style.getPropertyValue("--main-tall")).toBe("832px");
  });

  it("is measured in the text size that the person set", async () => {
    pagesAre([600, 800], [600, 800]);
    const root = document.documentElement;
    root.style.fontSize = "20px";
    try {
      mountView();
      await drawn();
      const rail = screen.getByRole("radiogroup");
      // 28.5 times 20 is 570, and a pixel less is only how a browser rounds.
      for (const [viewer, way] of [
        [568, "horizontal"],
        [569, "vertical"],
      ] as const) {
        widthsAre({ viewer });
        sizesChange();
        expect(rail).toHaveAttribute("aria-orientation", way);
      }
    } finally {
      root.style.fontSize = "";
    }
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

  it("holds the words that say why a page could not be drawn, and is as tall with them as with the page", async () => {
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

describe("the page after one as long as a till roll, with the small pages under it", () => {
  /** A page is 400 wide, as tall as its shape says, and begins 150 down the app's page. The long one is on the screen, which is scrolled so far. */
  async function after(top: number) {
    pagesAre([600, 800], [600, 3000]);
    const { main } = appPageOf(700);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      function (this: HTMLElement) {
        if (this.id === "main") return new DOMRect(0, 100, 400, 700);
        if (this.dataset.slot !== "page-frame") return new DOMRect();
        const [wide = 1, tall = 0] = this.style.aspectRatio
          .split("/")
          .map(Number);
        return new DOMRect(0, 150 - main.scrollTop, 400, (400 * tall) / wide);
      },
    );
    mountView();
    await drawn();
    await userEvent.click(radio(2));
    main.scrollTop = top;
    const moves: unknown[] = [];
    vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(
      function (this: HTMLElement, how) {
        moves.push([this.dataset.slot ?? this.dataset.page, how]);
      },
    );
    return moves;
  }

  const ITS_TOP = ["page-frame", { block: "start" }];

  it("is brought onto the screen when none of it would be there", async () => {
    // The long one is 2,000 tall, and its foot is at 450. The other is 533 tall.
    const moves = await after(1700);
    await userEvent.click(radio(1));
    expect(moves).toEqual([ITS_TOP]);
  });

  it("is brought there for a key too, and after it the small page that has the focus, no further than it must", async () => {
    const moves = await after(1700);
    await userEvent.keyboard("{Home}");
    expect(radio(1)).toHaveFocus();
    expect(moves).toEqual([ITS_TOP, ["1", { block: "nearest" }]]);
  });

  it("stays where it is under the finger while some of it is on the screen", async () => {
    // Its foot is at 183, and the screen shows the app's page from 100 on.
    const moves = await after(500);
    await userEvent.click(radio(1));
    expect(moves).toEqual([]);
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
    // A pixel more is only how a browser rounds.
    expect(frame()).toHaveAttribute("tabindex", "-1");
    expect(frame()).not.toHaveAttribute("role");
    // The screen is shorter now, and with it the frame.
    tall(700, 698);
    sizeChanges(frame());
    expect(frame()).toHaveAttribute("data-zoomed", "false");
    expect(frame()).toHaveAttribute("tabindex", "0");
    expect(screen.getByRole("region", { name: "Page 1" })).toBe(frame());
    // A page that is as tall as the frame has taken its place.
    tall(698, 698);
    sizeChanges(sheet());
    expect(frame()).toHaveAttribute("tabindex", "-1");
    expect(frame()).not.toHaveAttribute("aria-label");
  });
});

describe("what a person looks at when the frame gets another size", () => {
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

  it("is there again after a size at which the page's edge was in the way", async () => {
    const stand = layOut();
    mountView();
    await drawn();
    await press("Zoom in");
    await press("Zoom in");
    // The corner at the foot: the middle of the frame is three quarters across and seven eighths down.
    look(400, 1800);
    stand.width = 300;
    sizesChange();
    // The page ends at 1,800: it stops with its foot at the frame's.
    expect(scrolled()).toEqual([300, 1200]);
    fireEvent.scroll(frame());
    stand.width = 400;
    sizesChange();
    expect(scrolled()).toEqual([400, 1800]);
  });

  it("is what they moved to one side only, too", async () => {
    const stand = layOut();
    mountView();
    await drawn();
    await press("Zoom in");
    await press("Zoom in");
    look(0, 0);
    look(300, 0);
    stand.width = 300;
    sizesChange();
    // Five eighths across 600 is 375, with 150 to each side.
    expect(scrolled()).toEqual([225, 0]);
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

  it("is not lost to a scroll that the browser makes before the new size is heard of", async () => {
    const stand = layOut();
    mountView();
    await drawn();
    await press("Zoom in");
    look(200, 600);
    stand.width = 300;
    look(150, 600);
    sizesChange();
    expect(scrolled()).toEqual([150, 375]);
    stand.tall = 400;
    look(150, 500);
    sizesChange();
    // Half down is 675, and the middle of the frame is 200 down now.
    expect(scrolled()).toEqual([150, 475]);
  });

  it("stays in the middle of a frame that gets shorter after it got wider, as when a phone is turned", async () => {
    const stand = layOut();
    mountView();
    await drawn();
    await press("Zoom in");
    await press("Zoom in");
    look(400, 1200);
    stand.width = 500;
    sizesChange();
    // 1,000 by 3,000 in 500 by 600: three quarters across is 750, and five eighths down 1,875.
    expect(scrolled()).toEqual([500, 1575]);
    fireEvent.scroll(frame());
    stand.tall = 200;
    sizesChange();
    expect(scrolled()).toEqual([500, 1775]);
  });

  it("is the top of a page that they just turned to, as far to the side as they looked before", async () => {
    pagesAre([600, 1800], [600, 1800]);
    const stand = layOut();
    mountView();
    await drawn();
    await press("Zoom in");
    await press("Zoom in");
    look(300, 900);
    await press("Next page");
    expect(scrolled()).toEqual([300, 0]);
    stand.width = 600;
    sizesChange();
    // Five eighths across 1,200 is 750, with 300 to each side.
    expect(scrolled()).toEqual([450, 0]);
    stand.tall = 200;
    sizesChange();
    expect(scrolled()).toEqual([450, 0]);
    // What they see of it now is its first 200 of 3,600, and the middle of that is at 150 of 5,400.
    await press("Zoom in");
    expect(scrolled()).toEqual([825, 50]);
  });

  it.each(["at once", "a moment later"])(
    "is the top of another page, when its frame gets that page's height %s",
    async (when) => {
      pagesAre([600, 800], [800, 600]);
      const stand = layOut();
      mountView();
      await drawn();
      await press("Zoom in");
      look(100, 900);
      if (when === "at once") stand.tall = 450;
      await press("Next page");
      stand.tall = 450;
      sizesChange();
      expect(scrolled()).toEqual([100, 0]);
    },
  );

  it("is the middle of what they see of another page, which has its own shape", async () => {
    pagesAre([600, 1800], [800, 1200]);
    const stand = layOut();
    mountView();
    await drawn();
    await press("Zoom in");
    await press("Zoom in");
    look(0, 0);
    stand.ratio = 1.5;
    await press("Next page");
    await press("Zoom in");
    // 300 of 1,200 was the middle: 450 of 1,800, with 300 over it.
    expect(frame().scrollTop).toBe(150);
  });
});

describe("what a person looks at on a screen that got shorter", () => {
  it("is the middle of what they see now, when they make the page larger", async () => {
    const { tall } = appPageOf(700);
    const stand = layOut();
    mountView();
    await drawn();
    stand.main = new DOMRect(0, 100, 900, 300);
    tall.mockReturnValue(300);
    sizesChange();
    await press("Zoom in");
    // From 150 to 400 is on the screen: 125 down of 1,200, which is 187.5 of 1,800.
    expect(frame().scrollTop).toBe(187.5 - 125);
  });
});

describe("what a person looks at when only the screen gets shorter or taller", () => {
  /** A page at 100 %, 1,200 tall, in which nothing scrolls. The screen shows the app's page from 100 to 800. */
  async function wholePage(from = 150) {
    const { main, tall } = appPageOf(700);
    const stand = layOut({ from });
    stand.scrolled = () => main.scrollTop;
    const view = mountView();
    await drawn();
    return {
      main,
      /** Chooses a field whose box stands 230 down the page. A box is chosen by being drawn so, and nothing scrolls. */
      chooses: () => {
        choose(() => new DOMRect(60, from + 230 - main.scrollTop, 80, 20));
        view.turnTo(1);
      },
      goesTo: (top: number) => {
        main.scrollTop = top;
        fireEvent.scroll(main);
      },
      /** The screen shows this much of the app's page, from 100 down. Says how far it is scrolled then. */
      isTall: (height: number) => {
        stand.main = new DOMRect(0, 100, 900, height);
        tall.mockReturnValue(height);
        sizeChanges(main);
        return main.scrollTop;
      },
    };
  }

  it("is the top of a page that they see from there, and nothing moves", async () => {
    const { isTall } = await wholePage();
    expect(isTall(200)).toBe(0);
  });

  it("is the box that they chose", async () => {
    const { chooses, isTall } = await wholePage();
    chooses();
    // The screen shows from 100 to 300 now, and the box came to the middle of that.
    expect(isTall(200)).toBe(390 - 200);
  });

  it("is the line that they brought the screen to, also once they moved away from the box that they chose", async () => {
    const { chooses, goesTo, isTall } = await wholePage();
    chooses();
    goesTo(400);
    // The page shows from 350 down then, and 700 down in it, at 450, is the middle.
    expect(isTall(200)).toBe(400 + 450 - 200);
    // It is in sight, so nothing moves.
    expect(isTall(700)).toBe(650);
  });

  it.each([
    // The page's foot stands 50 over what the screen shows.
    { what: "under the paper", from: 150, top: 1300, chosen: false },
    {
      what: "under the paper, where they chose a field",
      from: 150,
      top: 1300,
      chosen: true,
    },
    // Its top stands 100 under it.
    {
      what: "over the paper, where they chose a field",
      from: 900,
      top: 0,
      chosen: true,
    },
  ])(
    "is not the paper for somebody who went on to what stands $what",
    async ({ from, top, chosen }) => {
      const { chooses, goesTo, isTall } = await wholePage(from);
      if (chosen) chooses();
      goesTo(top);
      expect(isTall(200)).toBe(top);
      expect(isTall(700)).toBe(top);
    },
  );
});

describe("what a person looks at when the screen is turned", () => {
  /** A page at 200 %, 2,400 tall in a frame of 600, with five eighths down in its middle. */
  async function enlarged() {
    const { main } = appPageOf(700);
    const stand = layOut();
    stand.scrolled = () => main.scrollTop;
    mountView();
    await drawn();
    await press("Zoom in");
    await press("Zoom in");
    look(0, 1200);
    return { main, stand };
  }

  it("comes back into sight with the app's page, and holds there", async () => {
    const { main, stand } = await enlarged();
    // What stands over the paper is taller now, and the frame begins under the screen's edge.
    stand.from = 950;
    stand.width = 300;
    sizesChange();
    // The frame's middle, 1,250 down, came to the middle of the screen, which is at 450.
    expect(main.scrollTop).toBe(1250 - 450);
    expect(frame().scrollTop).toBe(825);
    fireEvent.scroll(main);
    stand.from = 150;
    main.scrollTop = 0;
    stand.width = 400;
    sizesChange();
    expect(main.scrollTop).toBe(0);
    expect(frame().scrollTop).toBe(1200);
  });

  it("stays out of sight when it was, as somebody reads something else", async () => {
    const { main, stand } = await enlarged();
    // Of the frame only the last 90 px are on the screen, and their middle is at its edge.
    main.scrollTop = 560;
    fireEvent.scroll(main);
    stand.from = 50;
    stand.width = 300;
    sizesChange();
    expect(main.scrollTop).toBe(560);
  });

  it("comes along when it is a box that they chose at the very edge of the screen", async () => {
    const { main, stand } = await enlarged();
    // The frame ends under the foot of the screen, and the box stands 10 px over that.
    stand.from = 300;
    choose(() => new DOMRect(60, 780 - main.scrollTop, 80, 20));
    fireEvent.scroll(main);
    stand.from = 950;
    stand.width = 300;
    sizesChange();
    expect(main.scrollTop).toBeGreaterThan(0);
  });

  it("leaves the app's page alone while the frame stands on the screen whole, at whatever edge the place is", async () => {
    const { main, stand } = await enlarged();
    stand.main = new DOMRect(0, 100, 900, 660);
    // The page's foot, which the frame cannot bring to its middle.
    choose(
      () =>
        new DOMRect(
          60,
          150 - frame().scrollTop + 0.98 * 6 * stand.width - 10,
          80,
          20,
        ),
    );
    look(0, 1800);
    stand.width = 300;
    sizesChange();
    expect(frame().scrollTop).toBe(1200);
    // It stands 46 px over the foot of the screen now.
    expect(main.scrollTop).toBe(0);
  });

  it("is left where it is when the page cannot be drawn, whose frame is hidden then", async () => {
    pagesAre([600, 1800], [600, 1800]);
    const { main } = await enlarged();
    main.scrollTop = 300;
    fakePdf.holdRenders = true;
    await press("Next page");
    // They move down on it while it is on its way.
    look(0, 600);
    await vi.waitFor(() => {
      expect(pageRenders().at(-1)?.pageNo).toBe(2);
    });
    pageRenders().at(-1)?.fail(new Error("the page broke"));
    await screen.findByText("This page could not be drawn");
    sizesChange();
    expect(main.scrollTop).toBe(300);
  });

  it("does not take the line from somebody who types under the paper", async () => {
    const { main, stand } = await enlarged();
    const line = document.createElement("input");
    main.append(line);
    line.focus();
    stand.from = 950;
    stand.width = 300;
    sizesChange();
    expect(main.scrollTop).toBe(0);
    expect(frame().scrollTop).toBe(825);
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

  it("is there again when they make the page larger once more, though the page's edges were in the way", async () => {
    const main = await enlarged(1800);
    await press("Zoom out");
    fireEvent.scroll(frame());
    await press("Zoom in");
    expect(frame().scrollTop).toBe(1800);
    await press("Zoom 200%, back to 100%");
    fireEvent.scroll(main);
    // The page ends over the foot of the screen, so the middle of what is seen of it is another place.
    await press("Zoom in");
    await press("Zoom in");
    expect(frame().scrollTop).toBe(1800);
  });

  it("leaves the app's page alone when it is in sight", async () => {
    const main = await enlarged(600);
    await press("Zoom 200%, back to 100%");
    // Three eighths down is 600: under the middle of the screen, and well above its foot.
    expect(main.scrollTop).toBe(0);
  });
});

describe("a viewer that goes", () => {
  it("leaves nothing behind that listens or watches", async () => {
    appPageOf(700);
    const began = vi.spyOn(document, "addEventListener");
    const ended = vi.spyOn(document, "removeEventListener");
    const scrolls = (calls: readonly (readonly unknown[])[]) =>
      calls.filter(([type]) => type === "scroll");
    const view = mountView();
    await drawn();
    expect(scrolls(began.mock.calls)).toHaveLength(1);
    expect(FakeResizeObserver.live.size).toBeGreaterThan(0);
    view.unmount();
    expect(scrolls(ended.mock.calls)).toEqual(scrolls(began.mock.calls));
    expect(FakeResizeObserver.live.size).toBe(0);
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

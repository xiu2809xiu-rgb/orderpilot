import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakePdf } from "@/test/fakePdfjs";
import type { PdfReady } from "./paper";
import * as lib from "./pdfjs";
import { useDrawnPage } from "./useDrawnPage";

const SIZE = { widthPt: 600, heightPt: 800 };

/** What was copied on the page's own canvas, with the size it had then. */
let copies: { from: HTMLCanvasElement; width: number; height: number }[] = [];

function pageCanvas(options: { context?: boolean } = {}) {
  const element = document.createElement("canvas");
  const context = {
    drawImage: (from: HTMLCanvasElement) => {
      copies.push({ from, width: from.width, height: from.height });
    },
  };
  element.getContext = vi.fn(() =>
    options.context === false ? null : context,
  ) as unknown as HTMLCanvasElement["getContext"];
  return element;
}

interface Shown {
  pageNo: number;
  width: number;
  /** Another document than the first. */
  pdf?: PdfReady["pdf"];
}

/** A document of three pages. */
function open() {
  fakePdf.pages = [1, 2, 3].map(() => ({ width: 600, height: 800 }));
  return lib.openDocument(new ArrayBuffer(4)).promise;
}

/** The hook on a canvas of its own, over a document of three pages. */
async function mount(options: { keep?: boolean; context?: boolean } = {}) {
  const pdf = await open();
  const element = pageCanvas(options);
  const canvas = { current: element };
  const first: Shown = { pageNo: 1, width: 300 };
  const hook = renderHook(
    (shown: Shown) =>
      useDrawnPage(canvas, {
        pdf,
        lib,
        size: SIZE,
        ...shown,
        ...(options.keep === undefined ? {} : { keep: options.keep }),
      }),
    { initialProps: first },
  );
  return { element, ...hook };
}

const renders = (count: number) =>
  waitFor(() => {
    expect(fakePdf.renders).toHaveLength(count);
  });

/** Ends the drawing asked for as number `at`, and lets the hook hear of it. */
async function finish(at: number, result: { current: { drawn: boolean } }) {
  fakePdf.renders[at]?.finish();
  await waitFor(() => {
    expect(result.current.drawn).toBe(true);
  });
}

beforeEach(() => {
  copies = [];
  fakePdf.holdRenders = true;
});

describe("drawing the same page at another width, with keep", () => {
  it("leaves the first drawing in its place until the second is whole", async () => {
    const { element, result, rerender } = await mount({ keep: true });
    await renders(1);
    expect(fakePdf.renders[0]?.canvas).toBe(element);
    await finish(0, result);
    expect([element.width, element.height]).toEqual([300, 400]);

    rerender({ pageNo: 1, width: 600 });
    expect(result.current.drawn).toBe(true);
    await renders(2);
    const aside = fakePdf.renders[1]?.canvas;
    expect(aside).not.toBe(element);
    expect([aside?.width, aside?.height]).toEqual([600, 800]);
    // The page is still the first drawing, stretched: nothing of it was cleared.
    expect([element.width, element.height]).toEqual([300, 400]);
    expect(result.current.drawn).toBe(true);
    expect(copies).toEqual([]);

    fakePdf.renders[1]?.finish();
    await waitFor(() => {
      expect(copies).toEqual([{ from: aside, width: 600, height: 800 }]);
    });
    expect([element.width, element.height]).toEqual([600, 800]);
    expect(result.current.drawn).toBe(true);
    // What the second canvas held is given back at once.
    await waitFor(() => {
      expect([aside?.width, aside?.height]).toEqual([0, 0]);
    });
  });

  it("keeps the first drawing, and says nothing, when the second fails", async () => {
    const { element, result, rerender } = await mount({ keep: true });
    await renders(1);
    await finish(0, result);
    rerender({ pageNo: 1, width: 600 });
    await renders(2);
    fakePdf.renders[1]?.fail(new Error("out of memory"));
    await waitFor(() => {
      expect(fakePdf.renders[1]?.canvas?.width).toBe(0);
    });
    expect(result.current).toMatchObject({ drawn: true, failed: false });
    expect([element.width, element.height]).toEqual([300, 400]);
  });

  it("keeps the first drawing when the browser gives the page's canvas no context", async () => {
    const { element, result, rerender } = await mount({
      keep: true,
      context: false,
    });
    await renders(1);
    await finish(0, result);
    rerender({ pageNo: 1, width: 600 });
    await renders(2);
    fakePdf.renders[1]?.finish();
    await waitFor(() => {
      expect(fakePdf.renders[1]?.canvas?.width).toBe(0);
    });
    expect([element.width, element.height]).toEqual([300, 400]);
    expect(result.current).toMatchObject({ drawn: true, failed: false });
  });

  it("gives up a drawing that a third width overtakes, and never shows it", async () => {
    const { element, result, rerender } = await mount({ keep: true });
    await renders(1);
    await finish(0, result);
    rerender({ pageNo: 1, width: 600 });
    await renders(2);
    rerender({ pageNo: 1, width: 900 });
    await renders(3);
    expect(fakePdf.renders[1]?.cancel).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(fakePdf.renders[1]?.canvas?.width).toBe(0);
    });
    fakePdf.renders[2]?.finish();
    await waitFor(() => {
      expect(copies.map((copy) => copy.width)).toEqual([900]);
    });
    expect(element.width).toBe(900);
    expect(result.current.drawn).toBe(true);
  });

  it("draws the page straight on its canvas while no drawing of it is whole", async () => {
    const { element, result, rerender } = await mount({ keep: true });
    await renders(1);
    rerender({ pageNo: 1, width: 600 });
    await renders(2);
    expect(fakePdf.renders[1]?.canvas).toBe(element);
    expect(result.current.drawn).toBe(false);
    await finish(1, result);
    expect(copies).toEqual([]);
  });

  it("draws another page straight, and takes the old one off the screen at once", async () => {
    const { element, result, rerender } = await mount({ keep: true });
    await renders(1);
    await finish(0, result);
    rerender({ pageNo: 2, width: 300 });
    expect(result.current.drawn).toBe(false);
    await renders(2);
    expect(fakePdf.renders[1]).toMatchObject({ canvas: element, pageNo: 2 });
    await finish(1, result);
    // Page 2 is the one that is kept now.
    rerender({ pageNo: 2, width: 600 });
    await renders(3);
    expect(fakePdf.renders[2]?.canvas).not.toBe(element);
    expect(result.current.drawn).toBe(true);
  });

  it("shows a page again that a person came back to, even when it cannot be drawn a second time", async () => {
    const { element, result, rerender } = await mount({ keep: true });
    await renders(1);
    await finish(0, result);
    rerender({ pageNo: 2, width: 300 });
    rerender({ pageNo: 1, width: 300 });
    expect(result.current.drawn).toBe(false);
    await renders(2);
    expect(fakePdf.renders[1]).toMatchObject({ pageNo: 1 });
    expect(fakePdf.renders[1]?.canvas).not.toBe(element);
    fakePdf.renders[1]?.fail(new Error("out of memory"));
    await waitFor(() => {
      expect(result.current).toMatchObject({ drawn: true, failed: false });
    });
  });

  it("does not pass off what is left of another page as the one a person came back to, when that cannot be drawn", async () => {
    const { element, result, rerender } = await mount({ keep: true });
    await renders(1);
    await finish(0, result);
    rerender({ pageNo: 2, width: 300 });
    // Page 2 has begun on the canvas, which cleared page 1 from it.
    await renders(2);
    rerender({ pageNo: 1, width: 300 });
    await renders(3);
    expect(fakePdf.renders[2]).toMatchObject({ canvas: element, pageNo: 1 });
    fakePdf.renders[2]?.fail(new Error("out of memory"));
    await waitFor(() => {
      expect(result.current).toMatchObject({ drawn: false, failed: true });
    });
  });

  it("takes another document's page off the screen at once, though it has the same number", async () => {
    const { element, result, rerender } = await mount({ keep: true });
    await renders(1);
    await finish(0, result);
    rerender({ pageNo: 1, width: 300, pdf: await open() });
    expect(result.current.drawn).toBe(false);
    await renders(2);
    expect(fakePdf.renders[1]?.canvas).toBe(element);
    await finish(1, result);
  });

  it("says that a first drawing failed, and forgets it when another width is tried", async () => {
    const { element, result, rerender } = await mount({ keep: true });
    await renders(1);
    fakePdf.renders[0]?.fail(new Error("broken"));
    await waitFor(() => {
      expect(result.current.failed).toBe(true);
    });
    rerender({ pageNo: 1, width: 600 });
    expect(result.current).toMatchObject({ drawn: false, failed: false });
    await renders(2);
    expect(fakePdf.renders[1]?.canvas).toBe(element);
    await finish(1, result);
  });
});

describe("drawing the same page at another width, without keep", () => {
  it("draws straight on the page's canvas, and says that nothing is drawn meanwhile", async () => {
    const { element, result, rerender } = await mount();
    await renders(1);
    await finish(0, result);
    rerender({ pageNo: 1, width: 600 });
    expect(result.current.drawn).toBe(false);
    await renders(2);
    expect(fakePdf.renders[1]?.canvas).toBe(element);
    await finish(1, result);
    expect(copies).toEqual([]);
  });
});

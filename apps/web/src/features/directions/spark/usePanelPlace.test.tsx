import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePanelPlace } from "./usePanelPlace";

/** Where a box of the shell stands. jsdom has no layout, so the test moves it. */
interface Box {
  top: number;
  left: number;
  height: number;
}

const watched = new Set<Element>();
let changed: (() => void) | null = null;
let stopped = 0;

class WatchingObserver {
  constructor(callback: () => void) {
    changed = callback;
  }
  observe(box: Element) {
    watched.add(box);
  }
  unobserve(box: Element) {
    watched.delete(box);
  }
  disconnect() {
    stopped += 1;
    watched.clear();
  }
}

function put(box: Box, id: string, className = ""): HTMLElement {
  const element = document.createElement("div");
  element.id = id;
  element.className = className;
  element.getBoundingClientRect = () => box as DOMRect;
  document.body.append(element);
  return element;
}

const said = () => {
  const { style } = document.documentElement;
  return {
    top: style.getPropertyValue("--spark-top"),
    left: style.getPropertyValue("--spark-left"),
    foot: style.getPropertyValue("--spark-dock"),
  };
};

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", WatchingObserver);
  vi.stubGlobal("innerHeight", 900);
  watched.clear();
  changed = null;
  stopped = 0;
});

afterEach(() => {
  document.body.replaceChildren();
});

describe("where Spark's panel may stand", () => {
  it("is under the top bar, beside the side menu and above the strip at the foot, at once", () => {
    put({ top: 68, left: 301, height: 700 }, "main");
    put({ top: 768.4, left: 313, height: 120 }, "", "dx-dock");
    renderHook(usePanelPlace);
    expect(said()).toEqual({ top: "68px", left: "301px", foot: "132px" });
  });

  it("follows the page when a strip comes between the bar and the page, and when the card at the foot goes", () => {
    const page = { top: 68, left: 301, height: 700 };
    const strip = { top: 768, left: 313, height: 120 };
    const boxes = [put(page, "main"), put(strip, "", "dx-dock")];
    renderHook(usePanelPlace);
    expect([...watched]).toEqual(boxes);
    page.top = 116;
    strip.top = 0;
    strip.height = 0;
    act(() => {
      changed?.();
    });
    expect(said()).toEqual({ top: "116px", left: "301px", foot: "0px" });
  });

  it("follows the window", () => {
    const page = { top: 68, left: 301, height: 700 };
    put(page, "main");
    renderHook(usePanelPlace);
    page.left = 64;
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(said().left).toBe("64px");
  });

  it("never stands above the window's own top edge", () => {
    put({ top: -12, left: -4, height: 700 }, "main");
    renderHook(usePanelPlace);
    expect(said()).toMatchObject({ top: "0px", left: "0px" });
  });

  it("says nothing of a page it cannot find, so the style's own place counts", () => {
    renderHook(usePanelPlace);
    expect(said()).toEqual({ top: "", left: "", foot: "0px" });
  });

  it("leaves nothing behind, and stops looking", () => {
    const page = { top: 68, left: 301, height: 700 };
    put(page, "main");
    const { unmount } = renderHook(usePanelPlace);
    unmount();
    expect(said()).toEqual({ top: "", left: "", foot: "" });
    expect(stopped).toBe(1);
    window.dispatchEvent(new Event("resize"));
    expect(said()).toEqual({ top: "", left: "", foot: "" });
  });
});

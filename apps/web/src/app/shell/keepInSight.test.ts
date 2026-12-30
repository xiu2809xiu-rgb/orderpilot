import { afterEach, describe, expect, it, vi } from "vitest";
import { must } from "@/test/must";
import { keepInSight } from "./keepInSight";

// jsdom lays nothing out, so each box is stated here. The page is 390 by 700
// below a bar of 60, and what opens lies over its foot, from 700 to 750.
const PAGE = new DOMRect(0, 60, 390, 700);
const COVER = new DOMRect(16, 700, 300, 50);

function focusOn(control: DOMRect) {
  document.body.innerHTML =
    '<main id="main" tabindex="-1"><input /></main><div id="cover"></div>';
  const page = must(document.getElementById("main"));
  const input = must(document.querySelector("input"));
  const cover = must(document.getElementById("cover"));
  vi.spyOn(page, "getBoundingClientRect").mockReturnValue(PAGE);
  vi.spyOn(input, "getBoundingClientRect").mockReturnValue(control);
  vi.spyOn(cover, "getBoundingClientRect").mockReturnValue(COVER);
  const scrolled = vi.fn();
  // jsdom has no scrollIntoView.
  page.scrollIntoView = scrolled;
  input.scrollIntoView = scrolled;
  input.focus();
  return { page, cover, scrolled };
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("keepInSight", () => {
  it.each([
    ["half behind it", new DOMRect(20, 680, 200, 40)],
    ["all behind it", new DOMRect(20, 705, 200, 40)],
    ["behind it and past the end of the screen", new DOMRect(20, 740, 200, 40)],
  ])("brings a control back that is %s", (_where, control) => {
    const { cover, scrolled } = focusOn(control);
    keepInSight(cover);
    expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: "nearest" });
  });

  it.each([
    ["above it", new DOMRect(20, 660, 200, 40)],
    ["below it", new DOMRect(20, 750, 200, 40)],
    ["to its right", new DOMRect(316, 705, 60, 40)],
    ["to its left", new DOMRect(0, 705, 16, 40)],
    ["taller than what is left of the page", new DOMRect(20, 100, 200, 641)],
  ])("leaves the page alone for one that is %s", (_where, control) => {
    const { cover, scrolled } = focusOn(control);
    keepInSight(cover);
    expect(scrolled).not.toHaveBeenCalled();
  });

  it("leaves it alone when the focus is on the page itself, or outside it", () => {
    const { page, cover, scrolled } = focusOn(new DOMRect(20, 705, 200, 40));
    page.focus();
    keepInSight(cover);
    page.blur();
    keepInSight(cover);
    expect(scrolled).not.toHaveBeenCalled();
  });
});

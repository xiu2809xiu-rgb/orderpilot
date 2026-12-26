import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { titleWhenCut } from "./titleWhenCut";

afterEach(() => {
  vi.restoreAllMocks();
});

/** jsdom lays nothing out, so the words and their box are given a width. */
function show(text: string, widths: { text: number; box: number }) {
  render(<span onPointerEnter={titleWhenCut}>{text}</span>);
  const element = screen.getByText(text);
  vi.spyOn(Range.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, widths.text, 20),
  );
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, widths.box, 20),
  );
  fireEvent.pointerEnter(element);
  return element;
}

it("shows the whole name on hover when it is cut off", () => {
  const name = show("Muhammad Faizal bin Abdullah", { text: 233, box: 130 });
  expect(name).toHaveAttribute("title", "Muhammad Faizal bin Abdullah");
});

it("shows the whole name when less than a pixel of it is cut off", () => {
  const role = show("Management approver", { text: 122.4, box: 122 });
  expect(role).toHaveAttribute("title", "Management approver");
});

it("adds no tooltip to a name that shows whole, and takes an old one away", () => {
  const name = show("Mei Tan", { text: 60, box: 130 });
  expect(name).not.toHaveAttribute("title");
  // The window grew: the name that was cut off now fits.
  name.title = "Mei Tan";
  fireEvent.pointerEnter(name);
  expect(name).not.toHaveAttribute("title");
});

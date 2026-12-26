import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { titleWhenCut } from "./titleWhenCut";

/** jsdom lays nothing out, so the two widths are given to the element. */
function show(text: string, widths: { text: number; box: number }) {
  render(<span onPointerEnter={titleWhenCut}>{text}</span>);
  const element = screen.getByText(text);
  Object.defineProperties(element, {
    scrollWidth: { configurable: true, value: widths.text },
    clientWidth: { configurable: true, value: widths.box },
  });
  fireEvent.pointerEnter(element);
  return element;
}

it("shows the whole name on hover when it is cut off", () => {
  const name = show("Muhammad Faizal bin Abdullah", { text: 233, box: 130 });
  expect(name).toHaveAttribute("title", "Muhammad Faizal bin Abdullah");
});

it("adds no tooltip to a name that shows whole, and takes an old one away", () => {
  const name = show("Mei Tan", { text: 60, box: 130 });
  expect(name).not.toHaveAttribute("title");
  // The window grew: the name that was cut off now fits.
  name.title = "Mei Tan";
  fireEvent.pointerEnter(name);
  expect(name).not.toHaveAttribute("title");
});

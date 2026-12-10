import { fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SpotlightCard } from "@/components/kit/SpotlightCard";
import { must } from "@/test/must";
import { ClickPulse } from "./ClickPulse";

// The ring stays out of a card that tilts under the press (SpotlightCard with
// press), and stays for everything else, a plain SpotlightCard included.

const rings = () =>
  document.body.querySelectorAll<HTMLElement>(
    ".click-pulse-layer .click-pulse",
  );

afterEach(() => {
  vi.unstubAllGlobals();
});

function setup() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  render(
    <>
      <ClickPulse />
      <SpotlightCard press data-testid="press">
        <a href="/orders">Open orders</a>
      </SpotlightCard>
      <SpotlightCard data-testid="plain">
        <p>Held up</p>
      </SpotlightCard>
      <button type="button">Save</button>
    </>,
  );
}
const press = (node: Element) =>
  fireEvent.pointerDown(node, { isPrimary: true, button: 0 });

describe("the click ring on a card that tilts", () => {
  it("draws no ring for a press on the card, whatever part of it is hit", () => {
    setup();
    press(must(document.querySelector("a")));
    press(must(document.querySelector("[data-testid=press]")));
    expect(rings()).toHaveLength(0);
  });

  it("still draws one for a plain card and for a button", () => {
    setup();
    press(must(document.querySelector("[data-testid=plain] p")));
    expect(rings()).toHaveLength(1);
    press(must(document.querySelector("button")));
    expect(rings()).toHaveLength(2);
  });
});

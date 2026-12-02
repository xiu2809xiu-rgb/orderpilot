import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { must } from "@/test/must";
import { MAX_TILT, PRESS_SCALE } from "./pressTilt";
import { SpotlightCard } from "./SpotlightCard";

function reduceMotion(reduce: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reduce && query.includes("reduce"),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

/** A tile 200 by 100 at the corner of the page: jsdom lays nothing out. */
const BOX: DOMRect = {
  left: 0,
  top: 0,
  width: 200,
  height: 100,
  right: 200,
  bottom: 100,
  x: 0,
  y: 0,
  toJSON: () => ({}),
};

function tile(props: { press?: boolean } = { press: true }) {
  const onClick = vi.fn((event: { preventDefault: () => void }) => {
    event.preventDefault();
  });
  const view = render(
    <SpotlightCard data-testid="face" {...props}>
      <a href="/orders" onClick={onClick}>
        Open orders
      </a>
    </SpotlightCard>,
  );
  const face = screen.getByTestId("face");
  const wrapper = props.press ? must(face.parentElement) : face;
  wrapper.getBoundingClientRect = () => BOX;
  return { ...view, face, wrapper, onClick };
}

const down = (node: HTMLElement, init: PointerEventInit = {}) =>
  fireEvent.pointerDown(node, {
    isPrimary: true,
    button: 0,
    pointerId: 1,
    pointerType: "touch",
    clientX: 100,
    clientY: 50,
    ...init,
  });
const rx = (face: HTMLElement) => face.style.getPropertyValue("--press-rx");
const ry = (face: HTMLElement) => face.style.getPropertyValue("--press-ry");
const scale = (face: HTMLElement) =>
  face.style.getPropertyValue("--press-scale");
const spotOn = (face: HTMLElement) =>
  face.style.getPropertyValue("--kit-spot-on");

beforeEach(() => {
  reduceMotion(false);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("a card that is one target, pressed", () => {
  it("tilts toward the press point, shrinks, and gathers its light under the finger", () => {
    const { face, wrapper } = tile();
    down(wrapper, { clientX: 200, clientY: 100 });
    expect(face).toHaveAttribute("data-press", "down");
    // The bottom right corner sinks: a positive rotateY and a negative rotateX.
    expect(rx(face)).toBe(`${String(-MAX_TILT)}.00deg`);
    expect(ry(face)).toBe(`${String(MAX_TILT)}.00deg`);
    expect(scale(face)).toBe(String(PRESS_SCALE));
    expect(face.style.getPropertyValue("--kit-spot-x")).toBe("200px");
    expect(face.style.getPropertyValue("--kit-spot-y")).toBe("100px");
    expect(spotOn(face)).toBe("1");
  });

  it("tilts less nearer the middle and never more than the most", () => {
    const { face, wrapper } = tile();
    down(wrapper, { clientX: 150, clientY: 50 });
    expect(ry(face)).toBe("1.50deg");
    expect(rx(face)).toBe("0.00deg");
    down(wrapper, { clientX: 9000, clientY: -9000 });
    expect(ry(face)).toBe(`${String(MAX_TILT)}.00deg`);
    expect(rx(face)).toBe(`${String(MAX_TILT)}.00deg`);
  });

  it("lights a card for a touch, which the hover light ignores", () => {
    const { face, wrapper } = tile();
    fireEvent.pointerMove(wrapper, { pointerType: "touch", clientX: 40 });
    expect(spotOn(face)).toBe("0");
    down(wrapper, { pointerType: "touch" });
    expect(spotOn(face)).toBe("1");
  });

  it.each(["pointerUp", "pointerCancel", "pointerLeave"] as const)(
    "lets go on %s: the tilt and the scale clear, the face springs back, the light goes out",
    (name) => {
      vi.useFakeTimers();
      const { face, wrapper } = tile();
      down(wrapper);
      expect(face).toHaveAttribute("data-press", "down");
      fireEvent[name](wrapper, { pointerId: 1, pointerType: "touch" });
      expect(rx(face)).toBe("");
      expect(ry(face)).toBe("");
      expect(scale(face)).toBe("");
      expect(spotOn(face)).toBe("0");
      expect(face).toHaveAttribute("data-press", "release");
      expect(face.style.getPropertyValue("--press-ease")).toMatch(/^linear\(/);
      // Once the spring is done the face has no transform at all.
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(face).not.toHaveAttribute("data-press");
    },
  );

  it("keeps a mouse light on release, because the mouse is still over the card", () => {
    const { face, wrapper } = tile();
    down(wrapper, { pointerType: "mouse" });
    fireEvent.pointerUp(wrapper, { pointerId: 1, pointerType: "mouse" });
    expect(spotOn(face)).toBe("1");
    fireEvent.pointerLeave(wrapper, { pointerId: 1, pointerType: "mouse" });
    expect(spotOn(face)).toBe("0");
  });

  it("treats a move of more than 8 px as a scroll and lets go at once", () => {
    const { face, wrapper } = tile();
    down(wrapper, { clientX: 100, clientY: 50 });
    fireEvent.pointerMove(wrapper, {
      pointerId: 1,
      clientX: 108,
      clientY: 50,
    });
    expect(face).toHaveAttribute("data-press", "down");
    fireEvent.pointerMove(wrapper, {
      pointerId: 1,
      clientX: 100,
      clientY: 59,
    });
    expect(face).toHaveAttribute("data-press", "release");
    expect(scale(face)).toBe("");
  });

  it("answers the first finger and the main button only", () => {
    const { face, wrapper } = tile();
    down(wrapper, { isPrimary: false });
    down(wrapper, { button: 2, pointerType: "mouse" });
    expect(face).not.toHaveAttribute("data-press");
    down(wrapper);
    expect(face).toHaveAttribute("data-press", "down");
  });

  it.each(["pointerUp", "pointerCancel", "pointerLeave"] as const)(
    "keeps the first finger's press when a second pointer sends %s",
    (name) => {
      const { face, wrapper } = tile();
      down(wrapper);
      fireEvent[name](wrapper, { pointerId: 2, pointerType: "touch" });
      expect(face).toHaveAttribute("data-press", "down");
      expect(scale(face)).toBe("0.98");
      expect(spotOn(face)).toBe("1");
      fireEvent[name](wrapper, { pointerId: 1, pointerType: "touch" });
      expect(face).toHaveAttribute("data-press", "release");
      expect(scale(face)).toBe("");
    },
  );

  it("sets nothing for a person who asked for less motion", () => {
    reduceMotion(true);
    const { face, wrapper } = tile();
    down(wrapper);
    expect(face).not.toHaveAttribute("data-press");
    expect(rx(face)).toBe("");
    expect(scale(face)).toBe("");
    expect(spotOn(face)).toBe("0");
  });

  it("opens the link when the shrunk face leaves the press on the wrapper", () => {
    const { wrapper, onClick } = tile();
    fireEvent.click(wrapper);
    expect(onClick).toHaveBeenCalledTimes(1);
    // A click on the link itself is not forwarded a second time.
    fireEvent.click(screen.getByRole("link"));
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it("opens the link when a click lands on the face's own border", () => {
    const { face, onClick } = tile();
    fireEvent.click(face);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("keeps the wrapper still and tells the click ring to stay out", () => {
    const { face, wrapper } = tile();
    expect(wrapper).toHaveAttribute("data-pulse", "off");
    expect(wrapper).not.toHaveAttribute("style");
    down(wrapper);
    expect(wrapper).not.toHaveAttribute("style");
    expect(face).toHaveClass("kit-press-face");
  });
});

describe("a card without press", () => {
  it("is the same single element as before and ignores a press", () => {
    const { container, face } = tile({});
    expect(container.firstElementChild).toBe(face);
    expect(face).not.toHaveClass("kit-press-face");
    expect(face).not.toHaveAttribute("data-pulse");
    down(face, { clientX: 200, clientY: 100 });
    fireEvent.pointerUp(face);
    expect(face).not.toHaveAttribute("data-press");
    expect(rx(face)).toBe("");
    expect(scale(face)).toBe("");
    expect(spotOn(face)).toBe("0");
  });

  it("still follows a mouse and ignores a touch", () => {
    // jsdom has no IntersectionObserver, and a card then counts as still.
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe = vi.fn();
        disconnect = vi.fn();
      },
    );
    const { face } = tile({});
    fireEvent.pointerMove(face, { pointerType: "touch", clientX: 40 });
    expect(spotOn(face)).toBe("0");
    fireEvent.pointerMove(face, { pointerType: "mouse", clientX: 40 });
    expect(spotOn(face)).toBe("1");
    fireEvent.pointerLeave(face);
    expect(spotOn(face)).toBe("0");
  });
});

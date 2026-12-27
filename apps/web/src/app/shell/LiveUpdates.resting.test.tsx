import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { axeViolations } from "@/test/axe";
import { must } from "@/test/must";
import { LiveUpdates } from "./LiveUpdates";
import { TAP_MS } from "./useRestNotice";

const MINUTE = 60_000;
const RESTS =
  "This page stopped updating after half an hour without use. Move the pointer, tap or press a key to update it.";

const { held } = vi.hoisted(() => {
  // Before the page's watch for somebody starts, which is when it is loaded.
  // The time also passes by itself, or the accessibility check would never end.
  vi.useFakeTimers({
    toFake: [
      "Date",
      "setInterval",
      "clearInterval",
      "setTimeout",
      "clearTimeout",
    ],
    shouldAdvanceTime: true,
  });
  const latest = (): number => 0;
  return {
    held: {
      subscribe: () => () => undefined,
      latest,
      showAll: () => undefined,
    },
  };
});
vi.mock("@/lib/live/useLiveUpdates", () => ({ useLiveUpdates: () => held }));

const pass = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};
const use = (sign = "pointermove") => {
  act(() => {
    window.dispatchEvent(new Event(sign));
  });
};
const spoken = (container: HTMLElement) =>
  must(container.querySelector('[aria-live="polite"]'));
const open = () => render(<LiveUpdates onShown={() => undefined} />);

beforeEach(() => {
  held.latest = () => 0;
  use();
});

describe("a page that nobody has used for half an hour", () => {
  it("says that it has stopped updating, until somebody is back", async () => {
    const { container } = open();
    pass(29 * MINUTE);
    expect(screen.queryByTestId("page-rests")).toBeNull();

    pass(2 * MINUTE);
    expect(screen.getByTestId("page-rests")).toHaveTextContent(RESTS);
    expect(spoken(container)).toHaveTextContent(RESTS);
    expect(await axeViolations(container)).toEqual([]);

    use();
    pass(TAP_MS);
    expect(screen.queryByTestId("page-rests")).toBeNull();
    expect(spoken(container)).toBeEmptyDOMElement();
  });

  it("keeps the notice for as long as a tap takes, so that the tap on it presses nothing under it", () => {
    open();
    pass(31 * MINUTE);
    use("pointerdown");
    pass(TAP_MS - 100);
    expect(screen.getByTestId("page-rests")).toBeInTheDocument();
    pass(100);
    expect(screen.queryByTestId("page-rests")).toBeNull();
  });

  it("says so in the place of a change it had told of, which is there again afterwards", () => {
    held.latest = () => 1;
    open();
    expect(screen.getByTestId("page-changed")).toBeInTheDocument();
    pass(31 * MINUTE);
    expect(screen.getByTestId("page-rests")).toBeInTheDocument();
    expect(screen.queryByTestId("page-changed")).toBeNull();
    use();
    pass(TAP_MS);
    expect(screen.queryByTestId("page-rests")).toBeNull();
    expect(screen.getByTestId("page-changed")).toBeInTheDocument();
  });

  it("goes on resting when it takes the focus out of the notice that leaves", () => {
    held.latest = () => 1;
    render(
      <main id="main" tabIndex={-1}>
        <LiveUpdates onShown={() => undefined} />
      </main>,
    );
    screen.getByRole("button", { name: "Show the latest" }).focus();
    pass(31 * MINUTE);
    expect(screen.getByRole("main")).toHaveFocus();
    pass(MINUTE);
    expect(screen.getByTestId("page-rests")).toBeInTheDocument();
  });

  it("does not say once more afterwards that it shows the latest", () => {
    held.latest = () => 1;
    const { container, rerender } = open();
    fireEvent.click(screen.getByRole("button", { name: "Show the latest" }));
    held.latest = () => 0;
    rerender(<LiveUpdates onShown={() => undefined} />);
    expect(spoken(container)).toHaveTextContent(
      "The page now shows the latest.",
    );
    pass(31 * MINUTE);
    expect(spoken(container)).toHaveTextContent(RESTS);
    use();
    pass(TAP_MS);
    expect(spoken(container)).toBeEmptyDOMElement();
  });
});

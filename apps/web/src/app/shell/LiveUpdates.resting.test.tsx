import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { axeViolations } from "@/test/axe";
import { must } from "@/test/must";
import { LiveUpdates } from "./LiveUpdates";

const MINUTE = 60_000;
const RESTS =
  "This page stopped updating after half an hour without use. Move the pointer, tap or press a key to update it.";

const { held } = vi.hoisted(() => {
  // Before the page's watch for somebody starts, which is when it is loaded.
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  return { held: { subscribe: () => () => undefined, latest: () => 0 } };
});
vi.mock("@/lib/live/useLiveUpdates", () => ({ useLiveUpdates: () => held }));

const pass = (minutes: number) => {
  act(() => {
    vi.advanceTimersByTime(minutes * MINUTE);
  });
};
const use = () => {
  act(() => {
    window.dispatchEvent(new Event("pointermove"));
  });
};
const spoken = (container: HTMLElement) =>
  must(container.querySelector('[aria-live="polite"]'));

beforeEach(() => {
  held.latest = () => 0;
  use();
});

describe("a page that nobody has used for half an hour", () => {
  it("says that it has stopped updating, until somebody is back", async () => {
    const { container } = render(<LiveUpdates onShown={() => undefined} />);
    pass(29);
    expect(screen.queryByTestId("page-rests")).toBeNull();

    pass(2);
    expect(screen.getByTestId("page-rests")).toHaveTextContent(RESTS);
    expect(spoken(container)).toHaveTextContent(RESTS);
    expect(await axeViolations(container)).toEqual([]);

    use();
    expect(screen.queryByTestId("page-rests")).toBeNull();
    expect(spoken(container)).toBeEmptyDOMElement();
  });

  it("says so in the place of a change it had told of, which is there again afterwards", () => {
    held.latest = () => 1;
    render(<LiveUpdates onShown={() => undefined} />);
    expect(screen.getByTestId("page-changed")).toBeInTheDocument();
    pass(31);
    expect(screen.getByTestId("page-rests")).toBeInTheDocument();
    expect(screen.queryByTestId("page-changed")).toBeNull();
    use();
    expect(screen.queryByTestId("page-rests")).toBeNull();
    expect(screen.getByTestId("page-changed")).toBeInTheDocument();
  });
});

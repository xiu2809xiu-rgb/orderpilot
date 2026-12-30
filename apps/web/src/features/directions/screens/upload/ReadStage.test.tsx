import { act, render, screen } from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import i18n from "@/i18n";
import { axeViolations } from "@/test/axe";
import { ReadStage } from "./ReadStage";
import { reduceMotion } from "./uploadHarness";

beforeAll(async () => {
  await i18n.loadNamespaces(["components", "directions-intake"]);
});

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const pass = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};
const doing = () => screen.getByRole("status").textContent;
const filled = () =>
  screen.getByRole("progressbar").getAttribute("aria-valuenow");

describe("the scripted reading of a sample", () => {
  it("says that it is a script, and shows the three steps one after the other before the review", () => {
    const onDone = vi.fn();
    render(<ReadStage name="po-boxed-so-0102.pdf" onDone={onDone} />);
    expect(
      screen.getByRole("heading", { name: "po-boxed-so-0102.pdf" }),
    ).toHaveFocus();
    expect(screen.getByText("Demo: this reading is scripted")).toBeVisible();
    expect(screen.getByRole("progressbar")).toHaveAccessibleName(
      "Reading po-boxed-so-0102.pdf",
    );
    expect([doing(), filled()]).toEqual(["Reading the text", "0"]);
    pass(899);
    expect(doing()).toBe("Reading the text");
    pass(1);
    expect([doing(), filled()]).toEqual(["Finding out what it is", "33"]);
    pass(900);
    expect([doing(), filled()]).toEqual(["Reading the fields", "67"]);
    pass(900);
    // Full for a moment, so that it is seen to have come to its end.
    expect([doing(), filled()]).toEqual(["Reading the fields", "100"]);
    pass(299);
    expect(onDone).not.toHaveBeenCalled();
    pass(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("does not open the review after the person has left", () => {
    const onDone = vi.fn();
    const { unmount } = render(
      <ReadStage name="po-boxed-so-0102.pdf" onDone={onDone} />,
    );
    pass(900);
    pass(900);
    pass(900);
    unmount();
    pass(1_000);
    expect(onDone).not.toHaveBeenCalled();
  });

  it("is over in half a second for a person who asked for less motion", () => {
    reduceMotion();
    const onDone = vi.fn();
    render(<ReadStage name="po-boxed-so-0102.pdf" onDone={onDone} />);
    // Each step sets its own clock once it is drawn.
    pass(150);
    pass(150);
    pass(150);
    pass(49);
    expect(onDone).not.toHaveBeenCalled();
    pass(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("has no accessibility violations", async () => {
    const { container } = render(
      <ReadStage name="po-boxed-so-0102.pdf" onDone={vi.fn()} />,
    );
    vi.useRealTimers();
    expect(await axeViolations(container)).toEqual([]);
  });
});

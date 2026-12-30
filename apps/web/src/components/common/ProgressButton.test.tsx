import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Send } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { axeViolations } from "@/test/axe";
import { ProgressButton } from "./ProgressButton";
import { Toaster } from "./Toaster";

afterEach(() => {
  vi.useRealTimers();
});

type Props = Partial<ComponentProps<typeof ProgressButton>>;

const drawn = (props: Props) => (
  <ProgressButton progress="idle" {...props}>
    {props.children ?? "Save"}
  </ProgressButton>
);
const button = () => screen.getByRole("button");
const ring = () => button().querySelector(".lucide-loader-circle");
const tick = () => button().querySelector(".lucide-check.pg-tick");

describe("a button that shows its work", () => {
  it("is an ordinary button until it is pressed", async () => {
    const onClick = vi.fn();
    render(drawn({ onClick }));
    expect(button()).not.toHaveAttribute("aria-busy");
    expect(button()).not.toHaveAttribute("aria-disabled");
    expect(button()).not.toHaveAttribute("data-progress");
    expect(button().querySelector("svg")).toBeNull();
    await userEvent.click(button());
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("shows a ring while it works, keeps its name and the keyboard, and takes no second press", async () => {
    const onClick = vi.fn();
    const view = render(drawn({ onClick }));
    await userEvent.click(button());
    onClick.mockClear();
    view.rerender(drawn({ onClick, progress: "working" }));

    expect(ring()).not.toBeNull();
    expect(tick()).toBeNull();
    expect(button()).toHaveAccessibleName("Save");
    expect(button()).toHaveFocus();
    expect(button()).toHaveAttribute("aria-busy", "true");
    expect(button()).toHaveAttribute("aria-disabled", "true");
    expect(button()).toHaveAttribute("data-progress", "working");
    await userEvent.click(button());
    await userEvent.keyboard("{Enter} ");
    expect(onClick).not.toHaveBeenCalled();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it("shows a tick once it is done, and can be pressed again at once", async () => {
    const onClick = vi.fn();
    render(drawn({ onClick, progress: "done" }));
    expect(tick()).not.toBeNull();
    expect(ring()).toBeNull();
    expect(button()).toHaveAccessibleName("Save");
    expect(button()).not.toHaveAttribute("aria-busy");
    expect(button()).not.toHaveAttribute("aria-disabled");
    await userEvent.click(button());
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("still tells its page about a press while it only refuses, so the page can say why", async () => {
    const onClick = vi.fn();
    render(drawn({ onClick, "aria-disabled": true }));
    expect(button()).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(button());
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("does not send its form again, by a press or by Enter in a field", async () => {
    const onSubmit = vi.fn((event: { preventDefault: () => void }) => {
      event.preventDefault();
    });
    const form = (progress: "idle" | "working") => (
      <form onSubmit={onSubmit}>
        <input aria-label="Remarks" />
        {drawn({ type: "submit", progress })}
      </form>
    );
    const view = render(form("idle"));
    await userEvent.type(screen.getByRole("textbox"), "A{Enter}");
    expect(onSubmit).toHaveBeenCalledTimes(1);

    view.rerender(form("working"));
    await userEvent.type(screen.getByRole("textbox"), "B{Enter}");
    await userEvent.click(button());
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

describe("where the ring stands", () => {
  const ICON = <Send aria-hidden="true" />;
  it.each<[string, ReactNode, "pg-for-icon" | "pg-over-words"]>([
    ["the place of the icon before the words", [ICON, "Send"], "pg-for-icon"],
    [
      "the place of the icon, also when both come in a fragment",
      <>
        {ICON}
        {"Send"}
      </>,
      "pg-for-icon",
    ],
    ["the place of the words alone", "Send", "pg-over-words"],
    [
      "the place of the words when the icon comes after them",
      ["Send", ICON],
      "pg-over-words",
    ],
    [
      "the place of the words when they come in an element",
      <span key="words">{"Send"}</span>,
      "pg-over-words",
    ],
  ])("is %s", (_where, children, expected) => {
    const view = render(drawn({ children, className: "w-full" }));
    const other = expected === "pg-for-icon" ? "pg-over-words" : "pg-for-icon";
    expect(button()).not.toHaveClass(expected);

    for (const progress of ["working", "done"] as const) {
      view.rerender(drawn({ children, className: "w-full", progress }));
      expect(button()).toHaveClass(expected, "w-full");
      expect(button()).not.toHaveClass(other);
      expect(button().firstElementChild).toHaveClass("pg-mark");
    }
  });

  it("moves nothing in the button: the space beside its icon is the same before and meanwhile", () => {
    const children = [<Send key="icon" aria-hidden="true" />, "Send"];
    const view = render(drawn({ children }));
    expect(button()).toHaveAttribute("data-icon-edge", "start");
    view.rerender(drawn({ children, progress: "working" }));
    expect(button()).toHaveAttribute("data-icon-edge", "start");
  });
});

describe("what a screen reader hears of it", () => {
  const said = () => screen.queryByText("Working on it");

  it("hears that it takes a while after half a second, and no more once it ended", () => {
    vi.useFakeTimers();
    const page = (progress: Props["progress"]) => (
      <>
        {drawn({ progress })}
        <Toaster />
      </>
    );
    const view = render(page("idle"));
    view.rerender(page("working"));
    act(() => {
      vi.advanceTimersByTime(499);
    });
    expect(said()).toBeNull();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(said()).toHaveAttribute("aria-live", "polite");
    view.rerender(page("done"));
    expect(said()).toBeNull();
  });

  it("hears no more of a button that has gone away with its work", () => {
    vi.useFakeTimers();
    const page = (there: boolean) => (
      <>
        {there ? drawn({ progress: "working" }) : null}
        <Toaster />
      </>
    );
    const view = render(page(true));
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(said()).not.toBeNull();
    view.rerender(page(false));
    expect(said()).toBeNull();
  });
});

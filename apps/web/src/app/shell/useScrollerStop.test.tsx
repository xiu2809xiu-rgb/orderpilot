import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TAB_FOCUS_MARK, useScrollerStop } from "./useScrollerStop";

// jsdom has no layout, so `main`'s sizes are stood in for, as
// ScrollRegion.test.tsx does, and so are the frame clock and the observers
// that a browser drives. The rule is what is tested: when main is a tab stop.

const sizes = { scrollHeight: 400, clientHeight: 400 };
const frames: FrameRequestCallback[] = [];
const watched = new Set<Element>();
let resized: () => void = () => undefined;

class CapturedResizeObserver {
  constructor(callback: () => void) {
    resized = callback;
  }
  observe(target: Element) {
    watched.add(target);
  }
  unobserve(target: Element) {
    watched.delete(target);
  }
  disconnect() {
    watched.clear();
  }
}

function overflowing(on: boolean) {
  sizes.scrollHeight = on ? 1600 : 400;
}

/** One animation frame: what a browser runs after the changes of the last one. */
function flushFrame() {
  const due = frames.splice(0);
  for (const callback of due) callback(0);
}

/** The observers of a browser answer after the change, then the frame comes. */
async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0));
  flushFrame();
}

/**
 * `page` is called on each render of the shell, as AppShell writes
 * `<PageRegion />` inline: a render of the shell then makes a new element and
 * so renders the page. A `children` element made once would be skipped by React.
 */
function Shell({
  children,
  page,
}: {
  children?: ReactNode;
  page?: () => ReactNode;
}) {
  const main = useRef<HTMLElement>(null);
  const [wide, setWide] = useState(false);
  useScrollerStop(main);
  return (
    <div data-wide={wide}>
      <button
        onClick={() => {
          setWide((was) => !was);
        }}
      >
        Collapse
      </button>
      <main ref={main} id="main" tabIndex={-1}>
        {children}
        {page?.()}
      </main>
    </div>
  );
}

function mainOf(): HTMLElement {
  const main = document.getElementById("main");
  if (!main) throw new Error("main is not on the page");
  return main;
}

beforeEach(() => {
  sizes.scrollHeight = 400;
  sizes.clientHeight = 400;
  frames.length = 0;
  watched.clear();
  vi.stubGlobal("ResizeObserver", CapturedResizeObserver);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.push(callback);
    return frames.length;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {
    frames.length = 0;
  });
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(
    () => sizes.scrollHeight,
  );
  vi.spyOn(Element.prototype, "clientHeight", "get").mockImplementation(
    () => sizes.clientHeight,
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the page's scroller as a tab stop", () => {
  it("is a tab stop when it overflows and holds nothing that takes Tab", () => {
    overflowing(true);
    render(
      <Shell>
        <div>A loading shape</div>
      </Shell>,
    );
    expect(mainOf()).toHaveAttribute("tabindex", "0");
  });

  it("stays at -1 when everything fits, whatever it holds", () => {
    overflowing(false);
    const { rerender } = render(
      <Shell>
        <div>Text</div>
      </Shell>,
    );
    expect(mainOf()).toHaveAttribute("tabindex", "-1");
    rerender(
      <Shell>
        <button>Save</button>
      </Shell>,
    );
    expect(mainOf()).toHaveAttribute("tabindex", "-1");
  });

  it("stays at -1 when it overflows but holds a tab stop of its own", () => {
    overflowing(true);
    render(
      <Shell>
        <a href="/orders">Orders</a>
      </Shell>,
    );
    expect(mainOf()).toHaveAttribute("tabindex", "-1");
  });

  it("also counts a width that overflows", () => {
    vi.spyOn(Element.prototype, "scrollWidth", "get").mockReturnValue(900);
    vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(300);
    render(<Shell />);
    expect(mainOf()).toHaveAttribute("tabindex", "0");
  });

  it("goes to -1 when a button arrives", async () => {
    overflowing(true);
    const { rerender } = render(<Shell />);
    expect(mainOf()).toHaveAttribute("tabindex", "0");
    rerender(
      <Shell>
        <button>Save</button>
      </Shell>,
    );
    await settle();
    expect(mainOf()).toHaveAttribute("tabindex", "-1");
  });

  it("goes back to 0 when the button goes", async () => {
    overflowing(true);
    const { rerender } = render(
      <Shell>
        <button>Save</button>
      </Shell>,
    );
    expect(mainOf()).toHaveAttribute("tabindex", "-1");
    rerender(<Shell />);
    await settle();
    expect(mainOf()).toHaveAttribute("tabindex", "0");
  });

  it("goes back to 0 when the button becomes disabled", async () => {
    overflowing(true);
    const { rerender } = render(
      <Shell>
        <button>Save</button>
      </Shell>,
    );
    expect(mainOf()).toHaveAttribute("tabindex", "-1");
    rerender(
      <Shell>
        <button disabled>Save</button>
      </Shell>,
    );
    await settle();
    expect(mainOf()).toHaveAttribute("tabindex", "0");
  });

  it("works it out again when main changes size", () => {
    overflowing(false);
    render(<Shell />);
    expect(mainOf()).toHaveAttribute("tabindex", "-1");
    overflowing(true);
    resized();
    flushFrame();
    expect(mainOf()).toHaveAttribute("tabindex", "0");
    overflowing(false);
    resized();
    flushFrame();
    expect(mainOf()).toHaveAttribute("tabindex", "-1");
  });

  it("watches a new page's div, which is a new node after each page change", async () => {
    overflowing(false);
    const { rerender } = render(
      <Shell>
        <div key="first">First page</div>
      </Shell>,
    );
    const first = screen.getByText("First page");
    expect(watched.has(first)).toBe(true);
    expect(watched.has(mainOf())).toBe(true);

    rerender(
      <Shell>
        <div key="second">Second page</div>
      </Shell>,
    );
    await settle();
    const second = screen.getByText("Second page");
    expect(watched.has(second)).toBe(true);
    expect(watched.has(first)).toBe(false);

    // The new page grows past the screen: only its own size changes.
    overflowing(true);
    resized();
    flushFrame();
    expect(mainOf()).toHaveAttribute("tabindex", "0");
  });

  it("makes one working-out of many changes in one frame", async () => {
    overflowing(true);
    const { rerender } = render(<Shell />);
    frames.length = 0;
    rerender(
      <Shell>
        <button>One</button>
        <button>Two</button>
      </Shell>,
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    resized();
    resized();
    expect(frames).toHaveLength(1);
  });

  it("writes the attribute only when its value changes", async () => {
    overflowing(true);
    const { rerender } = render(<Shell />);
    const write = vi.spyOn(mainOf(), "setAttribute");
    rerender(
      <Shell>
        <p>More text</p>
      </Shell>,
    );
    await settle();
    expect(write).not.toHaveBeenCalled();
  });

  it("does not re-render the page when the stop flips", async () => {
    const user = userEvent.setup();
    overflowing(true);
    let renders = 0;
    const Page = () => {
      renders += 1;
      return <p>Page</p>;
    };
    render(<Shell page={() => <Page />} />);
    const before = renders;
    expect(mainOf()).toHaveAttribute("tabindex", "0");
    // In act, so that a state update made by a flip would be rendered at once.
    act(() => {
      overflowing(false);
      resized();
      flushFrame();
    });
    expect(mainOf()).toHaveAttribute("tabindex", "-1");
    expect(renders).toBe(before);
    // The count sees a render of the shell: this is what a flip would cause.
    await user.click(screen.getByRole("button", { name: "Collapse" }));
    expect(renders).toBeGreaterThan(before);
  });

  it("keeps the attribute when the shell renders again", async () => {
    const user = userEvent.setup();
    overflowing(true);
    render(<Shell />);
    expect(mainOf()).toHaveAttribute("tabindex", "0");
    await user.click(screen.getByRole("button", { name: "Collapse" }));
    expect(mainOf()).toHaveAttribute("tabindex", "0");
  });

  it("stops watching when the shell goes", () => {
    overflowing(true);
    // The prototype sees main's calls, and each call knows its target
    // (`mock.contexts`). jsdom's window has its own methods, so it is spied on
    // beside it. Only the hook's own types and targets are compared: React and
    // testing-library add listeners on the document that the hook never removes.
    const proto = EventTarget.prototype;
    const added = [
      vi.spyOn(proto, "addEventListener"),
      vi.spyOn(window, "addEventListener"),
    ];
    const removed = [
      vi.spyOn(proto, "removeEventListener"),
      vi.spyOn(window, "removeEventListener"),
    ];
    const { unmount } = render(<Shell />);
    const main = mainOf();
    // A frame is waiting when the shell goes: it must not run on a gone node.
    resized();
    expect(frames).toHaveLength(1);
    unmount();

    expect(watched.size).toBe(0);
    expect(frames).toHaveLength(0);
    const hookTypes = ["keydown", "keyup", "pointerdown", "blur", "focus"];
    // A name, not the node: toEqual would call two look-alike elements equal.
    const nameOf = (target: unknown) =>
      target === document
        ? "document"
        : target === window
          ? "window"
          : target === main
            ? "main"
            : null;
    const kept = (spies: typeof added) =>
      spies.flatMap((spy) =>
        spy.mock.calls.flatMap(([type, handler, options], index) => {
          const target = nameOf(spy.mock.contexts[index]);
          return target && hookTypes.includes(type)
            ? [{ target, type, handler, capture: Boolean(options) }]
            : [];
        }),
      );
    const attached = kept(added);
    const detached = kept(removed);
    expect(
      attached.map(({ target, type }) => `${target} ${type}`).sort(),
    ).toEqual(
      [
        "document keydown",
        "document keyup",
        "document pointerdown",
        "main blur",
        "main focus",
        // Only the window's blur is watched now: the window's focus is not.
        "window blur",
      ].sort(),
    );
    // Each one is removed with the same function, from the same target, with
    // the same capture flag: a removal that differs would leave it attached.
    for (const listener of attached) {
      expect(detached).toContainEqual(listener);
    }
  });

  it("sees no change of the page once the shell has gone", async () => {
    overflowing(true);
    const { unmount } = render(<Shell />);
    const main = mainOf();
    // No frame is waiting here, so a change that is seen would queue one.
    expect(frames).toHaveLength(0);
    unmount();
    main.appendChild(document.createElement("div"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(frames).toHaveLength(0);
  });

  describe("focus", () => {
    it("stays on main when the stop flips to -1", async () => {
      overflowing(true);
      const { rerender } = render(<Shell />);
      mainOf().focus();
      expect(mainOf()).toHaveFocus();
      rerender(
        <Shell>
          <button>Save</button>
        </Shell>,
      );
      await settle();
      expect(mainOf()).toHaveAttribute("tabindex", "-1");
      expect(mainOf()).toHaveFocus();
    });

    it("stays on main when the stop flips to 0", async () => {
      overflowing(true);
      const { rerender } = render(
        <Shell>
          <button>Save</button>
        </Shell>,
      );
      mainOf().focus();
      rerender(<Shell />);
      await settle();
      expect(mainOf()).toHaveAttribute("tabindex", "0");
      expect(mainOf()).toHaveFocus();
    });
  });

  describe("the mark that lets the ring show", () => {
    it("is set when Tab reaches main", async () => {
      const user = userEvent.setup();
      overflowing(true);
      render(<Shell />);
      await user.click(document.body);
      await user.tab();
      // The Collapse button comes first in the page; one more Tab is main.
      expect(screen.getByRole("button", { name: "Collapse" })).toHaveFocus();
      await user.tab();
      expect(mainOf()).toHaveFocus();
      expect(mainOf()).toHaveAttribute(TAB_FOCUS_MARK);
    });

    it("is not set by a focus from a script", () => {
      overflowing(true);
      render(<Shell />);
      mainOf().focus();
      expect(mainOf()).toHaveFocus();
      expect(mainOf()).not.toHaveAttribute(TAB_FOCUS_MARK);
    });

    it("is not set by a script's focus right after a key that is not Tab", () => {
      overflowing(true);
      render(<Shell />);
      fireEvent.keyDown(document.body, { key: "Enter" });
      mainOf().focus();
      expect(mainOf()).not.toHaveAttribute(TAB_FOCUS_MARK);
    });

    it("is not set by a script's focus right after a Tab was let go", () => {
      overflowing(true);
      render(<Shell />);
      fireEvent.keyDown(document.body, { key: "Tab" });
      fireEvent.keyUp(document.body, { key: "Tab" });
      mainOf().focus();
      expect(mainOf()).not.toHaveAttribute(TAB_FOCUS_MARK);
    });

    it("is not set by a script's focus right after a press of a pointer", () => {
      overflowing(true);
      render(<Shell />);
      fireEvent.keyDown(document.body, { key: "Tab" });
      fireEvent.pointerDown(document.body);
      mainOf().focus();
      expect(mainOf()).not.toHaveAttribute(TAB_FOCUS_MARK);
    });

    it("is set by a focus that follows a Tab keydown", () => {
      overflowing(true);
      render(<Shell />);
      fireEvent.keyDown(document.body, { key: "Tab" });
      mainOf().focus();
      expect(mainOf()).toHaveAttribute(TAB_FOCUS_MARK);
    });

    it("is not set by a script's focus after a Tab keydown and the window losing focus", () => {
      overflowing(true);
      render(<Shell />);
      fireEvent.keyDown(document.body, { key: "Tab" });
      window.dispatchEvent(new Event("blur"));
      mainOf().focus();
      expect(mainOf()).not.toHaveAttribute(TAB_FOCUS_MARK);
    });

    it("stays through a switch to another window and back", () => {
      overflowing(true);
      render(<Shell />);
      fireEvent.keyDown(document.body, { key: "Tab" });
      mainOf().focus();
      expect(mainOf()).toHaveAttribute(TAB_FOCUS_MARK);
      // The window goes: main gets its blur but is still the active element.
      expect(mainOf()).toHaveFocus();
      fireEvent.blur(mainOf());
      fireEvent.blur(window);
      expect(mainOf()).toHaveAttribute(TAB_FOCUS_MARK);
      // The window comes back, and main gets its focus event again.
      fireEvent.focus(window);
      fireEvent.focus(mainOf());
      expect(mainOf()).toHaveAttribute(TAB_FOCUS_MARK);
    });

    it("is not set by a script's focus that comes back with the window", () => {
      overflowing(true);
      render(<Shell />);
      mainOf().focus();
      expect(mainOf()).not.toHaveAttribute(TAB_FOCUS_MARK);
      fireEvent.blur(mainOf());
      fireEvent.blur(window);
      fireEvent.focus(window);
      fireEvent.focus(mainOf());
      expect(mainOf()).not.toHaveAttribute(TAB_FOCUS_MARK);
    });

    it("is not set by a script's focus after Alt+Tab away and back", () => {
      overflowing(true);
      render(<Shell />);
      // Alt+Tab is a Tab keydown, and its keyup goes to another window.
      fireEvent.keyDown(document.body, { key: "Alt" });
      fireEvent.keyDown(document.body, { key: "Tab" });
      fireEvent.blur(window);
      fireEvent.focus(window);
      mainOf().focus();
      expect(mainOf()).not.toHaveAttribute(TAB_FOCUS_MARK);
    });

    it("goes when focus leaves main", () => {
      overflowing(true);
      render(<Shell />);
      fireEvent.keyDown(document.body, { key: "Tab" });
      mainOf().focus();
      expect(mainOf()).toHaveAttribute(TAB_FOCUS_MARK);
      mainOf().blur();
      expect(mainOf()).not.toHaveAttribute(TAB_FOCUS_MARK);
    });

    it("stays while the page's content arrives, and main keeps the focus", async () => {
      overflowing(true);
      const { rerender } = render(<Shell />);
      fireEvent.keyDown(document.body, { key: "Tab" });
      mainOf().focus();
      rerender(
        <Shell>
          <button>Save</button>
        </Shell>,
      );
      await settle();
      expect(mainOf()).toHaveAttribute("tabindex", "-1");
      expect(mainOf()).toHaveFocus();
      expect(mainOf()).toHaveAttribute(TAB_FOCUS_MARK);
    });
  });
});

import { render, screen, waitFor } from "@testing-library/react";
import { createRef, type Ref } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const watch = vi.hoisted(() => ({
  end: vi.fn(),
  glide:
    vi.fn<(strip: HTMLElement, attribute: string, value: string) => void>(),
}));
vi.mock("./glide", () => ({
  watchGlide: (strip: HTMLElement, attribute: string, value: string) => {
    watch.glide(strip, attribute, value);
    return watch.end;
  },
}));
const { useGlide } = await import("./useGlide");

function Strip({
  attribute = "aria-current",
  value = "page",
  also,
}: {
  attribute?: string;
  value?: string;
  also?: Ref<HTMLUListElement>;
}) {
  return <ul ref={useGlide(attribute, value, also)} />;
}

beforeEach(() => {
  watch.end.mockClear();
  watch.glide.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the ref of a strip whose highlight glides", () => {
  it("watches the strip once the browser is idle, until the strip is gone", async () => {
    const { unmount } = render(<Strip />);
    const strip = screen.getByRole("list");
    expect(watch.glide).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(watch.glide).toHaveBeenCalledWith(strip, "aria-current", "page");
    });
    expect(watch.end).not.toHaveBeenCalled();
    unmount();
    expect(watch.end).toHaveBeenCalledOnce();
  });

  it("watches once, however often the strip is drawn again", async () => {
    const { rerender } = render(<Strip />);
    rerender(<Strip />);
    await waitFor(() => {
      expect(watch.glide).toHaveBeenCalled();
    });
    rerender(<Strip />);
    expect(watch.glide).toHaveBeenCalledOnce();
    expect(watch.end).not.toHaveBeenCalled();
  });

  it("watches for another mark once the strip has another one", async () => {
    const { rerender } = render(<Strip />);
    const strip = screen.getByRole("list");
    const watchesFor = (attribute: string, value: string) =>
      waitFor(() => {
        expect(watch.glide).toHaveBeenLastCalledWith(strip, attribute, value);
      });
    await watchesFor("aria-current", "page");
    rerender(<Strip value="step" />);
    await watchesFor("aria-current", "step");
    rerender(<Strip attribute="data-state" value="step" />);
    await watchesFor("data-state", "step");
    // Each watch ended before the next one began.
    expect(watch.glide).toHaveBeenCalledTimes(3);
    expect(watch.end).toHaveBeenCalledTimes(2);
  });

  it("does not begin for a strip that went before the browser was idle", async () => {
    vi.useFakeTimers();
    const { unmount } = render(<Strip />);
    unmount();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(watch.glide).not.toHaveBeenCalled();
  });

  it("does not begin for a strip that went while the code was on its way", async () => {
    vi.useFakeTimers();
    const { unmount } = render(<Strip />);
    vi.advanceTimersByTime(5_000);
    unmount();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(watch.glide).not.toHaveBeenCalled();
  });
});

describe("a ref of the caller's own for the same strip", () => {
  it("holds the strip, and lets it go with it", () => {
    const own = createRef<HTMLUListElement>();
    const { unmount } = render(<Strip also={own} />);
    expect(own.current).toBe(screen.getByRole("list"));
    unmount();
    expect(own.current).toBeNull();
  });

  it("is let go once the caller has another one, which gets the strip", () => {
    const [one, other] = [
      createRef<HTMLUListElement>(),
      createRef<HTMLUListElement>(),
    ];
    const { rerender } = render(<Strip also={one} />);
    rerender(<Strip also={other} />);
    expect(one.current).toBeNull();
    expect(other.current).toBe(screen.getByRole("list"));
  });

  it("may be a function that is told of the strip, and of its end", () => {
    const own = vi.fn<(strip: HTMLUListElement | null) => void>();
    const { unmount } = render(<Strip also={own} />);
    expect(own.mock.calls).toEqual([[screen.getByRole("list")]]);
    unmount();
    expect(own).toHaveBeenCalledTimes(2);
    expect(own).toHaveBeenLastCalledWith(null);
  });

  it("may be a function that hands back what takes it away", () => {
    const takeBack = vi.fn();
    const own = vi.fn(() => takeBack);
    const { unmount } = render(<Strip also={own} />);
    unmount();
    expect(takeBack).toHaveBeenCalledOnce();
    expect(own).toHaveBeenCalledOnce();
  });
});

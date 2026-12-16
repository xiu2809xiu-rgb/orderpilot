import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { manualFrames } from "@/test/webglStub";
import { DepthField } from "./DepthField";

const TOKENS = ["--a", "--b", "--c"] as const;

function stubResizeObserver() {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
}

// Says yes to every call, and hands out a context-losing extension to count.
function stubWebgl2() {
  const loseContext = vi.fn();
  const gl = new Proxy(
    {},
    {
      get: (_target, key) =>
        key === "getExtension"
          ? vi.fn(() => ({ loseContext }))
          : vi.fn(() => ({})),
    },
  ) as unknown as WebGL2RenderingContext;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    function (kind: string) {
      return kind === "webgl2" ? gl : null;
    } as HTMLCanvasElement["getContext"],
  );
  return loseContext;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the sign-in scene", () => {
  it("shows its CSS fallback where there is no WebGL2, hidden from assistive tech", () => {
    stubResizeObserver();
    const { container } = render(<DepthField tokens={TOKENS} />);
    const outer = container.firstElementChild;
    expect(outer?.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelector("[data-fallback]")).not.toBeNull();
    expect(container.querySelector("canvas")).toBeNull();
  });

  it("keeps a canvas, hidden from assistive tech, where WebGL2 works", () => {
    stubResizeObserver();
    stubWebgl2();
    const { container } = render(<DepthField tokens={TOKENS} />);
    expect(container.querySelector("canvas")?.getAttribute("aria-hidden")).toBe(
      "true",
    );
  });

  it("runs a frame loop, and stops it when paused", () => {
    stubResizeObserver();
    stubWebgl2();
    const frames = manualFrames();
    const { rerender } = render(<DepthField tokens={TOKENS} />);
    expect(frames.waiting).toBe(1);
    act(() => {
      frames.step();
    });
    expect(frames.waiting).toBe(1);
    rerender(<DepthField tokens={TOKENS} paused />);
    expect(frames.waiting).toBe(0);
  });

  it("stops its frame loop when it unmounts", () => {
    stubResizeObserver();
    const loseContext = stubWebgl2();
    const frames = manualFrames();
    const { unmount } = render(<DepthField tokens={TOKENS} />);
    expect(frames.waiting).toBe(1);
    unmount();
    expect(frames.waiting).toBe(0);
    expect(loseContext).toHaveBeenCalledTimes(1);
  });
});

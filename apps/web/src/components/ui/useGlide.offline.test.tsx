import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useGlide } from "./useGlide";

const asked = vi.hoisted(() => vi.fn());
vi.mock("./glide", () => {
  asked();
  throw new Error("The network is gone.");
});

function Strip() {
  return <ul ref={useGlide("aria-current", "page")} />;
}

afterEach(() => {
  vi.useRealTimers();
});

it("leaves the strip as it is when the code of the glide cannot be had", async () => {
  vi.useFakeTimers();
  render(<Strip />);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(asked).toHaveBeenCalled();
  // A failure that nobody handles would fail the whole run.
  expect(screen.getByRole("list")).not.toHaveAttribute("data-glides");
});

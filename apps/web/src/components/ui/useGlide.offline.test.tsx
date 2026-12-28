import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useGlide } from "./useGlide";

const asked = vi.hoisted(() => vi.fn());
vi.mock("./glide", () => {
  asked();
  throw new Error("The network is gone.");
});

function Strip() {
  const [current, setCurrent] = useState("One");
  return (
    <nav ref={useGlide("aria-current", "page")}>
      {["One", "Two"].map((name) => (
        <button
          key={name}
          type="button"
          aria-current={name === current ? "page" : undefined}
          onClick={() => {
            setCurrent(name);
          }}
        >
          {name}
        </button>
      ))}
    </nav>
  );
}

afterEach(() => {
  vi.useRealTimers();
});

it("lets a person pick when the code of the glide cannot be had", async () => {
  vi.useFakeTimers();
  render(<Strip />);
  // A failure that nobody handles would fail the whole run.
  await vi.advanceTimersByTimeAsync(5_000);
  expect(asked).toHaveBeenCalled();
  expect(screen.getByRole("navigation")).not.toHaveAttribute("data-glides");
  fireEvent.click(screen.getByRole("button", { name: "Two" }));
  expect(screen.getByRole("button", { current: "page" })).toHaveTextContent(
    "Two",
  );
});

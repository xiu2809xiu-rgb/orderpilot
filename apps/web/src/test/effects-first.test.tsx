import { render, screen, waitFor } from "@testing-library/react";
import { useEffect, useRef, useState } from "react";
import { expect, it, onTestFinished } from "vitest";

function busyFor(ms: number) {
  const end = performance.now() + ms;
  while (performance.now() < end);
}

/** Takes the focus in an effect, as a card does that comes in place of a button. */
function Heading() {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  // React works 5 ms at a stretch. After a drawing that took longer it lets the
  // page run on, and gives the effects a turn of their own.
  busyFor(10);
  return (
    <h2 ref={heading} tabIndex={-1}>
      Reading
    </h2>
  );
}

function LateHeading() {
  const [here, setHere] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      setHere(true);
    }, 20);
    return () => {
      clearTimeout(timer);
    };
  }, []);
  return here ? <Heading /> : null;
}

/**
 * Keeps the machine busy at the worst moment: the page has changed, the wait of
 * the testing library is over, and its last timer is due before React's turn.
 */
function busyRightAfterAChange() {
  const changes = new MutationObserver(() => {
    void (async () => {
      for (let step = 0; step < 200; step++) await Promise.resolve();
      busyFor(5);
    })();
  });
  changes.observe(document.body, { childList: true, subtree: true });
  onTestFinished(() => {
    changes.disconnect();
  });
}

it("goes on after findBy only once React has run the effects of what was found", async () => {
  busyRightAfterAChange();
  render(<LateHeading />);
  expect(await screen.findByRole("heading")).toHaveFocus();
});

it("does the same after waitFor", async () => {
  busyRightAfterAChange();
  render(<LateHeading />);
  await waitFor(() => {
    expect(screen.queryByRole("heading")).not.toBeNull();
  });
  expect(screen.getByRole("heading")).toHaveFocus();
});

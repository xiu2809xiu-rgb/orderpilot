import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSessionStore } from "@/stores/session";
import { axeViolations } from "@/test/axe";
import { sessionFor } from "@/test/fixtures";
import { must } from "@/test/must";
import { startWork } from "./longWork";
import { toast } from "./toast";
import { Toaster } from "./Toaster";
import { useWorkStatus } from "./workStatus";

beforeEach(() => {
  vi.useFakeTimers();
  render(<Toaster />);
});
afterEach(() => {
  vi.useRealTimers();
});

const cards = () =>
  document.querySelectorAll<HTMLElement>('[data-slot="work-card"]');
const bar = () =>
  screen.getByRole("progressbar", { name: "Preparing the file" });
const corner = () => screen.getByRole("region", { name: "Messages" });
const passes = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};
/** Does what a running piece of work does, and lets the page draw it. */
const then = (what: () => void) => {
  act(what);
};

describe("long work", () => {
  it("shows a card once it has taken a while, and none before", () => {
    const work = startWork("Preparing the file");
    passes(399);
    expect(cards()).toHaveLength(0);
    // Nothing to see: the corner is one pixel, and covers nothing.
    expect(corner()).toHaveClass("size-px");
    passes(1);
    expect(cards()).toHaveLength(1);
    expect(corner()).not.toHaveClass("size-px");
    expect(bar()).toHaveAttribute("aria-valuenow", "0");
    then(work.end);
    expect(cards()).toHaveLength(0);
    expect(corner()).toHaveClass("size-px");
  });

  it("shows none at all when it ends sooner", () => {
    const work = startWork("Preparing the file");
    passes(200);
    then(work.end);
    passes(5_000);
    expect(cards()).toHaveLength(0);
    expect(useWorkStatus.getState().slow).toBe(0);
  });

  it("says how many rows are in, also what was told before the card came", () => {
    const work = startWork("Preparing the file");
    work.tell(200, 1204);
    passes(400);
    expect(screen.getByText("200 of 1,204 rows")).toBeVisible();
    expect(bar()).toHaveAttribute("aria-valuenow", "17");
    then(() => {
      work.tell(602, 1204);
    });
    expect(screen.getByText("602 of 1,204 rows")).toBeVisible();
    expect(bar()).toHaveAttribute("aria-valuenow", "50");
    expect(bar()).toHaveAttribute("aria-valuetext", "602 of 1,204 rows");
    then(work.end);
  });

  it("gives each step its part, and keeps the count when the rows are in", () => {
    const work = startWork("Preparing the file", 2);
    work.tell(150, 300);
    passes(400);
    const parts = () => [...bar().children];
    expect(parts()).toHaveLength(2);
    expect(bar()).toHaveAttribute("aria-valuenow", "25");
    then(() => {
      work.tell(300, 300);
      work.next();
    });
    expect(bar()).toHaveAttribute("aria-valuenow", "50");
    // The light has moved on to the second: something is still being done.
    expect(parts().map((part) => part.hasAttribute("data-running"))).toEqual([
      false,
      true,
    ]);
    expect(screen.getByText("300 of 300 rows")).toBeVisible();
    then(work.end);
  });

  it("shows several at once, and each goes when its own work ends", () => {
    const file = startWork("Preparing the file");
    const view = startWork("Preparing the print view");
    passes(400);
    expect(cards()).toHaveLength(2);
    then(file.end);
    expect(cards()).toHaveLength(1);
    expect(cards()[0]).toHaveTextContent("Preparing the print view");
    then(view.end);
    expect(cards()).toHaveLength(0);
  });

  it("stays gone when the work tells of more rows after its end, or ends twice", () => {
    const work = startWork("Preparing the file");
    passes(500);
    expect(useWorkStatus.getState().slow).toBe(1);
    then(work.end);
    then(() => {
      work.tell(300, 300);
      work.next();
      work.end();
    });
    expect(cards()).toHaveLength(0);
    // Counted down once: a second time would hide the words of other work.
    expect(useWorkStatus.getState().slow).toBe(0);
  });

  it.each([
    ["signs out", null],
    ["is followed by somebody else", sessionFor("FINANCE")],
  ])(
    "goes with the person who started it when that person %s",
    (_, session) => {
      const sign = (who: ReturnType<typeof sessionFor> | null) => {
        act(() => {
          useSessionStore.setState({
            status: who ? "active" : "anonymous",
            session: who,
          });
        });
      };
      sign(sessionFor("SUPPORT"));
      const work = startWork("Preparing the file");
      work.tell(200, 1204);
      passes(500);
      expect(cards()).toHaveLength(1);
      // Signed in again as the same person, for example after a renewal.
      sign(sessionFor("SUPPORT"));
      expect(cards()).toHaveLength(1);
      expect(work.isOver()).toBe(false);
      sign(session);
      expect(cards()).toHaveLength(0);
      expect(useWorkStatus.getState().slow).toBe(0);
      expect(work.isOver()).toBe(true);
      // What still comes in is not shown to whoever sits there now.
      then(() => {
        work.tell(400, 1204);
        work.end();
      });
      expect(cards()).toHaveLength(0);
      expect(useWorkStatus.getState().slow).toBe(0);
    },
  );

  it("tells what it asked for to stop when the person goes, and at nothing else", () => {
    const sign = (who: ReturnType<typeof sessionFor> | null) => {
      act(() => {
        useSessionStore.setState({
          status: who ? "active" : "anonymous",
          session: who,
        });
      });
    };
    sign(sessionFor("SUPPORT"));
    const left = startWork("Making the audit pack");
    const done = startWork("Preparing the file");
    // Whoever hears that it stops has to find it over, or they would say why.
    const wasOver: boolean[] = [];
    left.gone.addEventListener("abort", () => {
      wasOver.push(left.isOver());
    });
    // The session of the same person is renewed every few minutes.
    sign(sessionFor("SUPPORT"));
    expect(left.gone.aborted).toBe(false);
    done.end();
    sign(null);
    expect(left.gone.aborted).toBe(true);
    expect(wasOver).toEqual([true]);
    expect(done.gone.aborted).toBe(false);
  });

  it("listens for who is signed in only while it works", () => {
    const stopped = vi.fn();
    vi.spyOn(useSessionStore, "subscribe").mockReturnValueOnce(stopped);
    const work = startWork("Preparing the file");
    expect(stopped).not.toHaveBeenCalled();
    work.end();
    expect(stopped).toHaveBeenCalledOnce();
  });

  it("is at its beginning, and not at a broken number, when there is no row", () => {
    const work = startWork("Preparing the file");
    work.tell(0, 0);
    passes(400);
    expect(screen.getByText("0 of 0 rows")).toBeVisible();
    expect(bar()).toHaveAttribute("aria-valuenow", "0");
    then(work.end);
  });

  it("counts one row as one", () => {
    const work = startWork("Preparing the file");
    work.tell(1, 1);
    passes(400);
    expect(screen.getByText("1 of 1 row")).toBeVisible();
    then(work.end);
  });

  it("counts papers where papers come in", () => {
    const work = startWork("Making the audit pack", 1, "papers");
    work.tell(1, 1);
    passes(400);
    expect(screen.getByText("1 of 1 paper")).toBeVisible();
    then(() => {
      work.tell(120, 1256);
    });
    expect(screen.getByText("120 of 1,256 papers")).toBeVisible();
    then(work.end);
  });

  it("says that it is working to a screen reader once, not each count", () => {
    const work = startWork("Preparing the file");
    work.tell(200, 1204);
    passes(500);
    const card = must(cards()[0]);
    expect(card.closest("[aria-live]")).toBeNull();
    expect(card.querySelector("[role=status], [aria-live]")).toBeNull();
    expect(screen.getByText("Working on it")).toHaveAttribute(
      "aria-live",
      "polite",
    );
    then(work.end);
    expect(screen.queryByText("Working on it")).toBeNull();
  });

  it("stands under the messages, where the word about its end comes", () => {
    const work = startWork("Preparing the file");
    passes(400);
    then(() => {
      toast.done("Order SO-2042 saved");
      toast.failed("The change was not saved");
    });
    const words = corner().textContent;
    const at = (text: string) => words.indexOf(text);
    expect(at("Order SO-2042 saved")).toBeGreaterThanOrEqual(0);
    expect(at("Preparing the file")).toBeGreaterThan(
      at("The change was not saved"),
    );
    then(work.end);
  });

  it("passes axe", async () => {
    const work = startWork("Preparing the file", 2);
    work.tell(150, 300);
    passes(500);
    vi.useRealTimers();
    expect(await axeViolations(document.body)).toEqual([]);
    then(work.end);
  });
});

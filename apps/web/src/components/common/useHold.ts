import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from "react";

/** How long a press must last to count as meant. The fill grows for as long. */
export const HOLD_MS = 1_000;

/** Two presses closer together than this are one: a double-click, or a key that bounces. */
export const ONE_PRESS_MS = 500;

/** How long it stays full after it was confirmed: until the page says that it works. */
const SETTLE_MS = 100;

/**
 * Where a confirmation stands. `rest`: nothing was pressed. `holding`: it is
 * held down, not for long enough yet. `once`: it was pressed and let go, so one
 * more press confirms. `full`: letting go confirms. `done`: it has just
 * confirmed, and the page has yet to say that it works.
 */
export type HoldStage = "rest" | "holding" | "once" | "full" | "done";

interface Hold {
  /**
   * Whether all that it needs is there. If not, a press goes to `onConfirm` at
   * once, whose own check says what is missing.
   */
  ready: boolean;
  /** It works already, or cannot be used now. */
  off: boolean;
  onConfirm: () => void;
}

/**
 * Confirms a step that is hard to undo, by one rule for a mouse, a finger and
 * a key: hold it for a second and let go, or press it twice. The second way is
 * for whoever cannot hold, and it is how a screen reader, a switch and a voice
 * press: often with a click and nothing before it. It has no time limit.
 *
 * It counts when it is let go of, so sliding off or leaving with the focus
 * takes it back (WCAG 2.5.2). Only a key that is pressed with Cmd counts while
 * it is down.
 */
export function useHold({ ready, off, onConfirm }: Hold) {
  const [stage, setStage] = useState<HoldStage>("rest");
  // The events can come faster than the page is drawn, so they keep their own.
  const at = useRef<HoldStage>("rest");
  /** What holds it down: a pointer by its number, or a key by its name. */
  const heldBy = useRef<number | string | null>(null);
  const downAt = useRef(0);
  const upAt = useRef(-Infinity);
  const timer = useRef<number>(undefined);

  const go = (next: HoldStage) => {
    at.current = next;
    setStage(next);
  };
  const goLater = (next: HoldStage, ms: number) => {
    timer.current = window.setTimeout(() => {
      go(next);
    }, ms);
  };
  const giveUp = () => {
    window.clearTimeout(timer.current);
    heldBy.current = null;
    go("rest");
  };

  // The events carry their own times: a page that was busy when a finger
  // tapped must not take the tap for a hold.
  const down = (by: number | string, now: number) => {
    if (heldBy.current !== null || now - upAt.current < ONE_PRESS_MS) return;
    // Presses that waited behind a busy page must not confirm it again.
    if (at.current === "done") return;
    heldBy.current = by;
    const isSecond = at.current === "once";
    // The second press confirms however short it is.
    downAt.current = isSecond ? -Infinity : now;
    go(isSecond ? "full" : "holding");
    if (!isSecond) goLater("full", HOLD_MS);
  };
  const up = (by: number | string, now: number) => {
    // Also when it did not count, so that the click which follows does not either.
    upAt.current = now;
    if (heldBy.current !== by) return;
    window.clearTimeout(timer.current);
    heldBy.current = null;
    if (now - downAt.current < HOLD_MS) {
      go("once");
      return;
    }
    go("done");
    goLater("rest", SETTLE_MS);
    onConfirm();
  };

  useEffect(() => {
    if (off) giveUp();
  }, [off]);
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
    },
    [],
  );

  // Otherwise it is a button like any other, or none.
  const listens = ready && !off;
  const isPress = ({ key }: KeyboardEvent) => key === "Enter" || key === " ";
  const handlers = {
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      if (!listens || !event.isPrimary || event.button !== 0) return;
      const { target, pointerId } = event;
      // A finger belongs to what it touched, here the words inside of the
      // button, wherever it goes. Set free, it leaves as a mouse does.
      if (target instanceof Element && target.hasPointerCapture(pointerId))
        target.releasePointerCapture(pointerId);
      down(pointerId, event.timeStamp);
    },
    onPointerUp(event: PointerEvent) {
      if (listens) up(event.pointerId, event.timeStamp);
    },
    onPointerLeave(event: PointerEvent) {
      if (heldBy.current === event.pointerId) giveUp();
    },
    onPointerCancel(event: PointerEvent) {
      if (heldBy.current === event.pointerId) giveUp();
    },
    onKeyDown(event: KeyboardEvent) {
      if (!listens || !isPress(event)) return;
      // The browser would press the button itself, with Enter again and again.
      event.preventDefault();
      if (event.repeat) return;
      down(event.key, event.timeStamp);
      // A Mac does not say when a key is let go of that was pressed with Cmd.
      if (event.metaKey) up(event.key, event.timeStamp);
    },
    onKeyUp(event: KeyboardEvent) {
      if (!listens || !isPress(event)) return;
      event.preventDefault();
      up(event.key, event.timeStamp);
    },
    onBlur: giveUp,
    onContextMenu(event: MouseEvent) {
      // A finger that rests somewhere asks for a menu.
      if (heldBy.current !== null) event.preventDefault();
    },
    onClick(event: MouseEvent<HTMLButtonElement>) {
      if (!ready) {
        onConfirm();
        return;
      }
      down("click", event.timeStamp);
      up("click", event.timeStamp);
      // Safari gives a pressed button no focus, and a first press is taken back
      // when the focus leaves.
      if (at.current === "once") event.currentTarget.focus();
    },
  };
  return { stage, handlers };
}

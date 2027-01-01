import type { Draft } from "@orderpilot/shared";
import { useRef, type RefObject } from "react";
import { DiscardDialog } from "./DiscardDialog";
import { SendDialog } from "./SendDialog";

/** The question on screen, about the message as it was when the person asked. */
export interface Asked {
  to: "send" | "discard";
  seen: Draft;
  /** Whether sending it also finishes the person's own open task. */
  finishesTask: boolean;
}

/** The send and discard questions of one card. */
export function CardDialogs({
  asked,
  headingRef,
  sendRef,
  discardRef,
  onSend,
  onDiscard,
  onClose,
}: {
  asked: Asked | null;
  headingRef: RefObject<HTMLHeadingElement | null>;
  sendRef: RefObject<HTMLButtonElement | null>;
  discardRef: RefObject<HTMLButtonElement | null>;
  onSend: (seen: Draft) => Promise<void>;
  onDiscard: (seen: Draft, reason: string) => Promise<void>;
  onClose: () => void;
}) {
  // After a press the button may be gone, so focus goes to the heading.
  const pressed = useRef(false);
  const returnTo = (button: RefObject<HTMLButtonElement | null>) => () => {
    const after = pressed.current ? headingRef.current : button.current;
    pressed.current = false;
    return after;
  };
  const done = () => {
    pressed.current = true;
    onClose();
  };
  if (asked?.to === "send") {
    return (
      <SendDialog
        draft={asked.seen}
        finishesTask={asked.finishesTask}
        onClose={onClose}
        onSend={async () => {
          await onSend(asked.seen);
          done();
        }}
        returnTo={returnTo(sendRef)}
      />
    );
  }
  if (asked?.to === "discard") {
    return (
      <DiscardDialog
        subject={asked.seen.subject}
        onClose={onClose}
        onDiscard={async (reason) => {
          await onDiscard(asked.seen, reason);
          done();
        }}
        returnTo={returnTo(discardRef)}
      />
    );
  }
  return null;
}

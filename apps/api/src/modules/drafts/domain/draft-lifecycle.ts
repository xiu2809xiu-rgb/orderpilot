import type { DraftStatus } from "@orderpilot/shared";
import { DRAFT_OPEN_LIMIT } from "@orderpilot/shared";
import { ConflictError } from "../../../common/domain-error.js";

/** What a person may do to a draft that is not final. */
export type DraftAction = "edit" | "discard" | "send";

/** A move the lifecycle does not allow: the draft has already ended, or the person saw an older text. */
export class DraftMoveRefusedError extends ConflictError {}

/**
 * The states of a draft and the moves between them. DRAFT can be edited, and
 * stays DRAFT with a higher version each time. DRAFT can be discarded.
 * SENT and DISCARDED are final. "Edited" is a flag the version tells, not a
 * status: the audit trail keeps each edit. The database says the same in its
 * trigger and CHECK constraints, as a second line of defence.
 *
 * SENT is reached only by `DraftSendService`, for a person who holds
 * `drafts.send`, and never by the AI: no other code calls the "send" move.
 */
export class DraftLifecycle {
  static readonly OPEN_LIMIT = DRAFT_OPEN_LIMIT;

  /** The status after `action`, or a refusal naming why not. */
  next(status: DraftStatus, action: DraftAction): DraftStatus {
    if (status !== "DRAFT") {
      throw new DraftMoveRefusedError(
        status === "SENT"
          ? "This draft was sent and cannot be changed."
          : "This draft was discarded and cannot be changed.",
      );
    }
    if (action === "send") return "SENT";
    return action === "discard" ? "DISCARDED" : "DRAFT";
  }

  /** The person changes what they saw, and nobody has changed it since. */
  assertSeen(current: number, seen: number): void {
    if (current !== seen) {
      throw new DraftMoveRefusedError(
        "Someone changed this draft since you opened it. Reload it and try again.",
      );
    }
  }

  /** At most five open drafts for one order, so the AI cannot flood a card. */
  hasRoom(openCount: number): boolean {
    return openCount < DraftLifecycle.OPEN_LIMIT;
  }

  assertRoom(openCount: number): void {
    if (!this.hasRoom(openCount)) {
      throw new ConflictError(
        `This order already has ${String(DraftLifecycle.OPEN_LIMIT)} open drafts. Discard one first.`,
      );
    }
  }
}

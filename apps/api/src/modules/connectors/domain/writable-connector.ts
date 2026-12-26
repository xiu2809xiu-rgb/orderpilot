import type { ApprovedWrite } from "../writes/domain/approved-write.js";
import type { SystemConnector } from "./system-connector.js";

export type WrittenKind = "customer" | "purchase-order";

export interface WriteResult {
  /** The number the other system gave the record, or null when the command makes none. */
  readonly reference: {
    readonly kind: WrittenKind;
    readonly number: string;
  } | null;
  /** How many requests changed something. */
  readonly steps: number;
}

/**
 * How a write that did not finish ended. `rejected`: the system said no and
 * nothing was written. `partial`: a header was made and a later step failed,
 * and there is no delete, so a person finishes or removes it. `unknown`: the
 * request may have been applied. `not-sent`: it failed before anything went out.
 */
export type WriteFailureOutcome =
  "rejected" | "partial" | "unknown" | "not-sent";

export class WriteFailure extends Error {
  constructor(
    readonly outcome: WriteFailureOutcome,
    readonly reference: WriteResult["reference"],
    readonly steps: number,
    /** The other system's error code, or one of ours: never its message. */
    readonly code: string | null,
  ) {
    super(`The write ended ${outcome}`);
  }
}

/**
 * A connector that can change records. It does so only for a grant, which a
 * person's approval made, so a caller cannot write without one and cannot
 * change a command after it was approved.
 */
export interface WritableConnector extends SystemConnector {
  write(grant: ApprovedWrite): Promise<WriteResult>;
}

export function isWritable(
  connector: SystemConnector,
): connector is WritableConnector {
  return (
    connector.writable &&
    typeof (connector as Partial<WritableConnector>).write === "function"
  );
}

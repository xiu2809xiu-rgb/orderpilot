import type { Role } from "@orderpilot/shared";
import type { RefusalReason } from "./domain/write-approval-rules.js";

/** The person taking a step: an id and a role, as the sign-in knows them. */
export interface WriteActor {
  readonly id: string;
  readonly role: Role;
}

/** Where the request came from, for the audit trail. */
export interface WriteRequestInfo {
  readonly ip: string | null;
  readonly traceId: string;
}

/**
 * Whether this person may take this step at all. It is required on every step
 * and is the consumer's call into area 4's policy (`AuthorisationService.enforce`),
 * so the framework never guesses who may approve and a step with no check cannot
 * be written by forgetting it. It throws to refuse; the refusal is audited here.
 */
export type Authorise = (actor: WriteActor) => Promise<void>;

/** Every reason a step is refused, in the audit trail and in the error's details. */
export type StepRefusal =
  | RefusalReason
  | "not-permitted"
  | "self-approval"
  | "already-decided"
  | "write-unsupported";

export const WRITE_ENTITY = "ConnectorWriteApproval";

export type WriteReport =
  | {
      readonly outcome: "done";
      readonly reference: string | null;
      readonly steps: number;
    }
  | {
      readonly outcome: "rejected";
      readonly code: string | null;
    }
  | {
      readonly outcome: "partial";
      readonly reference: string | null;
      readonly steps: number;
      readonly code: string | null;
    }
  | { readonly outcome: "unknown"; readonly reference: string | null }
  | { readonly outcome: "not-sent" };

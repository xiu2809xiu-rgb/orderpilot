import type { Role } from "@orderpilot/shared";

/** Who is asking, and from which request. Built by the controller from the session. */
export interface DraftCaller {
  readonly userId: string;
  readonly role: Role;
  /** The request id: every audit row of the request carries it. */
  readonly requestId: string;
  readonly ip: string | null;
}

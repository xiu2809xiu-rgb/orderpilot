import type { WriteCommand } from "./write-command.js";

// The set is private to this module and has no exporter of its own: the one
// function that adds to it, `issueApprovedWrite`, is imported by the approval
// gate alone (a static test says so). A plain object with the same fields is
// not in the set, so an adapter that asks `isIssued` refuses it.
const issued = new WeakSet<ApprovedWrite>();

/**
 * The capability to make one write: proof that a second person approved this
 * exact command and that the approval was spent for it just now. It is read-only
 * data. Only the gate can make one that `isIssued` accepts.
 */
export class ApprovedWrite {
  /** @internal Use `issueApprovedWrite`; a grant made any other way is not issued. */
  constructor(
    readonly approvalId: string,
    readonly connectorId: string,
    readonly previewHash: string,
    readonly command: WriteCommand,
  ) {
    Object.freeze(this);
  }
}

/** Makes a grant the adapter will accept. Called by `approval-gate.ts` and by tests. */
export function issueApprovedWrite(parts: {
  readonly approvalId: string;
  readonly connectorId: string;
  readonly previewHash: string;
  readonly command: WriteCommand;
}): ApprovedWrite {
  const grant = new ApprovedWrite(
    parts.approvalId,
    parts.connectorId,
    parts.previewHash,
    structuredClone(parts.command),
  );
  issued.add(grant);
  return grant;
}

export function isIssued(grant: unknown): grant is ApprovedWrite {
  return grant instanceof ApprovedWrite && issued.has(grant);
}

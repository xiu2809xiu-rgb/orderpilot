import type { DomainError } from "../../common/domain-error.js";
import type { RefusalRule } from "./draft-auditor.js";
import type { StoredDraft } from "./draft.repository.js";

/**
 * A rule that stopped a send, thrown from inside the send's transaction so
 * that the transaction rolls back and the row lock is released. It carries
 * what to audit and what to answer, and nothing is written inside: the audit
 * row of a refusal joins an open transaction, and would roll back with it. The
 * service catches this after the rollback, writes the row in a transaction of
 * its own, and throws `error`.
 */
export class SendRefused extends Error {
  constructor(
    readonly rule: RefusalRule,
    readonly extra: Record<string, unknown>,
    readonly error: DomainError,
    readonly row: StoredDraft,
  ) {
    super("A draft was refused at send.");
    this.name = "SendRefused";
  }
}

import { Inject, Injectable, Logger } from "@nestjs/common";
import type { DraftCreate } from "@orderpilot/shared";
import { AuditService } from "../../audit/audit.service.js";
import { parseReservedAddress } from "../mail/domain/reserved-address.js";
import type { DraftCaller } from "./draft-caller.js";
import type { StoredDraft } from "./draft.repository.js";
import { draftDigest } from "./domain/draft-digest.js";

/** Why a request was refused, as the audit row of the refusal names it. */
export type RefusalRule =
  | "kind-or-subject"
  | "recipient"
  | "content"
  | "note-to-writer"
  | "cap"
  | "request-open"
  | "price-masked";

/** Why a send did not leave the system, as the audit row names it. Never the server's own words. */
export type SendFailureReason = "connect" | "timeout" | "rejected" | "disabled";

/**
 * The audit rows of drafts, shared by the use cases that write them. What an
 * audit row may say about a draft is sizes and a digest, never the text.
 */
@Injectable()
export class DraftAuditor {
  private readonly logger = new Logger(DraftAuditor.name);

  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  /** What an audit row may say about a draft: sizes and a digest, never the text. */
  shapeOf(row: StoredDraft): Record<string, unknown> {
    const domain = parseReservedAddress(row.recipient);
    return {
      kind: row.kind,
      subjectType: row.subjectType,
      subjectNo: row.subjectNo,
      origin: row.origin,
      version: row.version,
      recipientDomain: domain.ok ? domain.domain : null,
      subjectLength: row.subject.length,
      bodyLength: row.body.length,
      digest: draftDigest(row.recipient, row.subject, row.body),
    };
  }

  /** Joins the open transaction, if there is one: the row stays or goes with the work. */
  record(
    caller: DraftCaller,
    action: string,
    row: StoredDraft,
    event: { summary: string; changes: Record<string, unknown> },
  ): Promise<unknown> {
    return this.audit.record({
      actor: { kind: "user", userId: caller.userId, role: caller.role },
      action,
      entityType: "Draft",
      entityId: row.id,
      summary: event.summary,
      changes: event.changes,
      ip: caller.ip,
      traceId: caller.requestId,
    });
  }

  /**
   * A refusal is audited in a transaction of its own, because the request's
   * own work is rolled back or never started. One row to a refused request,
   * with the rule and sizes and never the refused text. An audit outage is
   * logged and does not change the answer. It must be called outside any
   * transaction that is about to roll back, or the row goes with it.
   */
  async refuse(
    caller: DraftCaller,
    rule: RefusalRule,
    about: DraftCreate | StoredDraft | null,
    extra: Record<string, unknown> = {},
  ): Promise<void> {
    try {
      await this.audit.record({
        actor: { kind: "user", userId: caller.userId, role: caller.role },
        action: "draft.refused",
        entityType: "Draft",
        entityId:
          about === null ? "none" : "id" in about ? about.id : about.subjectNo,
        summary: "A draft message request was refused by a rule.",
        changes: {
          rule,
          ...(about === null
            ? {}
            : {
                kind: about.kind,
                subjectType: about.subjectType,
                subjectNo: about.subjectNo,
              }),
          ...extra,
        },
        ip: caller.ip,
        traceId: caller.requestId,
      });
    } catch (error) {
      this.logger.error(
        {
          traceId: caller.requestId,
          rule,
          errorName: error instanceof Error ? error.name : "NonError",
        },
        "Could not audit a draft refusal",
      );
    }
  }

  /**
   * A send that did not happen, audited in a transaction of its own after the
   * send's transaction rolled back. The reason is one of four words: nothing
   * the mail server said, and no host, reaches the row. Never throws.
   */
  async failed(
    caller: DraftCaller,
    row: StoredDraft,
    reason: SendFailureReason,
  ): Promise<void> {
    try {
      await this.audit.record({
        actor: { kind: "user", userId: caller.userId, role: caller.role },
        action: "draft.send_failed",
        entityType: "Draft",
        entityId: row.id,
        summary: "A draft message was not sent.",
        changes: {
          reason,
          kind: row.kind,
          subjectType: row.subjectType,
          subjectNo: row.subjectNo,
          version: row.version,
        },
        ip: caller.ip,
        traceId: caller.requestId,
      });
    } catch (error) {
      this.logger.error(
        {
          traceId: caller.requestId,
          reason,
          errorName: error instanceof Error ? error.name : "NonError",
        },
        "Could not audit a failed send",
      );
    }
  }
}

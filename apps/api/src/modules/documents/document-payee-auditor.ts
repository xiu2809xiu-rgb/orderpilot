import { Inject, Injectable } from "@nestjs/common";
import type {
  BankDetailKey,
  PayeeCheck,
  PayeeIssuer,
} from "@orderpilot/shared";
import { AuditService } from "../../audit/audit.service.js";
import type { DocumentActor, DocumentRequest } from "./document-types.js";
import type { PayeeDetailNote } from "./domain/payee/payee-rules.js";

/**
 * Writes the audit row of who a document asks to be paid (#633, ADR 0113):
 * codes, a vendor number and a version. Never a bank detail, not even its last
 * four: the hold's own row has those. The keys are not the details' names,
 * because the audit view masks everything called by those, and how a detail was
 * given is what an auditor reads this row for.
 */
@Injectable()
export class DocumentPayeeAuditor {
  constructor(@Inject(AuditService) private readonly audit: AuditService) {}

  /** Joins the caller's transaction, so a rolled-back decision leaves no row. */
  async decided(
    actor: DocumentActor,
    facts: {
      readonly documentId: string;
      readonly documentVersion: number;
      readonly issuer: PayeeIssuer;
      /** What the paper itself says, or null when the rules could not tell. */
      readonly suggested: PayeeIssuer | null;
      readonly vendorNo: string | null;
      readonly notes: Readonly<Record<BankDetailKey, PayeeDetailNote>> | null;
      readonly check: PayeeCheck["outcome"] | null;
    },
    request: DocumentRequest,
  ): Promise<void> {
    await this.audit.record({
      actor: { kind: "user", userId: actor.userId, role: actor.role },
      action: "document.payee-decided",
      entityType: "Document",
      entityId: facts.documentId,
      summary: `${actor.displayName} decided who a document asks to be paid`,
      changes: {
        documentId: facts.documentId,
        issuer: facts.issuer,
        suggested: facts.suggested ?? "none",
        vendorNo: facts.vendorNo ?? "none",
        accountNoHow: facts.notes?.bankAccountNo ?? "none",
        swiftHow: facts.notes?.swiftCode ?? "none",
        ibanHow: facts.notes?.iban ?? "none",
        bankCheck: facts.check ?? "none",
        documentVersion: facts.documentVersion,
        demoSession: actor.demo,
      },
      ip: request.ip,
      traceId: request.traceId,
    });
  }
}

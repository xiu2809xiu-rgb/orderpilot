import { Inject, Injectable } from "@nestjs/common";
import {
  BANK_DETAIL_KEYS,
  asksToBePaid,
  type DocumentPayee,
  type DocumentPayeeDecisionBody,
  type PayeeCheck,
  type PayeeDetail,
} from "@orderpilot/shared";
import { ConflictError } from "../../common/domain-error.js";
import type { ChangeInfo } from "../governance/approval-setup.service.js";
import { BankDetailHoldService } from "../governance/bank-detail-hold.service.js";
import type { SealedBankDetails } from "../governance/domain/bank-details.js";
import { BANK_HOLD_MASKING_RULES, mask } from "../governance/domain/masking.js";
import {
  VendorLookup,
  type KnownVendor,
} from "../master-data/vendor-lookup.js";
import { DocumentClock } from "./document-clock.js";
import { DocumentFieldsReadService } from "./document-fields-read.service.js";
import { DocumentFilingService } from "./document-filing.service.js";
import { DocumentPayeeAuditor } from "./document-payee-auditor.js";
import {
  DocumentPayeeRepository,
  type StoredPayee,
  type VendorPayee,
} from "./document-payee.repository.js";
import {
  DocumentReviewRunner,
  done,
  refuse,
  vanished,
  type Outcome,
  type Refusal,
} from "./document-review-runner.js";
import type {
  DocumentActor,
  DocumentRecord,
  DocumentRequest,
} from "./document-types.js";
import { DocumentRepository } from "./document.repository.js";
import {
  PayeeRules,
  type PayeeDetailNote,
} from "./domain/payee/payee-rules.js";
import {
  PaymentBoxReader,
  type PaymentBox,
  type PrintedParties,
} from "./domain/payee/payment-box-reader.js";
import { namesSpectra } from "./domain/extraction/rule-parties.js";
import { servesFields } from "./domain/review/type-decision.js";

/** The paper as the rules read it now, with what a person decided about its fields. */
interface Paper {
  readonly box: PaymentBox;
  readonly parties: PrintedParties;
}

/** A decision ready to be stored, with how each detail was given for the audit row. */
interface NewPayee {
  readonly ok: true;
  readonly payee: Pick<StoredPayee, "issuer" | "vendor">;
  readonly notes: Readonly<
    Record<(typeof BANK_DETAIL_KEYS)[number], PayeeDetailNote>
  > | null;
}

/** The fields of a PI that say who it is made out to. */
const MADE_OUT_TO: readonly string[] = ["customerName", "billTo"];

const decidedType = (document: DocumentRecord) =>
  document.classification?.decidedType ?? null;

const byOf = (actor: DocumentActor, request: DocumentRequest): ChangeInfo => ({
  actor: { kind: "user", userId: actor.userId, role: actor.role },
  ip: request.ip,
  traceId: request.traceId,
});

/**
 * Who a proforma invoice asks to be paid, and into which account (#633, ADR
 * 0113). The paper is read by rule, a person decides, and a vendor's details go
 * to area 4's control when the document is confirmed. Full numbers live in
 * memory for one request: what is stored is what `seal` gives back.
 */
@Injectable()
export class DocumentPayeeService {
  private readonly reader = new PaymentBoxReader();
  private readonly rules = new PayeeRules();

  constructor(
    @Inject(DocumentRepository) private readonly documents: DocumentRepository,
    @Inject(DocumentPayeeRepository)
    private readonly payees: DocumentPayeeRepository,
    @Inject(DocumentFieldsReadService)
    private readonly gate: DocumentFieldsReadService,
    @Inject(DocumentReviewRunner) private readonly runner: DocumentReviewRunner,
    @Inject(DocumentPayeeAuditor)
    private readonly auditor: DocumentPayeeAuditor,
    @Inject(DocumentFilingService)
    private readonly filing: DocumentFilingService,
    @Inject(DocumentClock) private readonly clock: DocumentClock,
    @Inject(VendorLookup) private readonly vendors: VendorLookup,
    @Inject(BankDetailHoldService)
    private readonly holds: BankDetailHoldService,
  ) {}

  async view(
    actor: DocumentActor,
    id: string,
    request: DocumentRequest,
  ): Promise<DocumentPayee> {
    const document = await this.gate.open(actor, id, request, "payee.read");
    if (!asksToBePaid(decidedType(document))) {
      throw new ConflictError("This document asks nobody to be paid.", [
        { path: "document", message: "payee_not_asked" },
      ]);
    }
    return this.viewOf(actor, document);
  }

  async decide(
    actor: DocumentActor,
    id: string,
    body: DocumentPayeeDecisionBody,
    request: DocumentRequest,
  ): Promise<DocumentPayee> {
    await this.gate.open(actor, id, request, "payee.review");
    // Business Central is asked before the transaction, so no lock waits for it.
    const vendor =
      body.issuer === "VENDOR" ? await this.vendors.find(body.vendorNo) : null;
    if (vendor !== null) {
      await this.vendors.rememberBankDetails(vendor.no, byOf(actor, request));
    }
    const document = await this.runner.run(
      actor,
      id,
      "payee.review",
      request,
      "documentVersion",
      () => this.decideInLock(actor, id, body, vendor, request),
    );
    return this.viewOf(actor, document);
  }

  /** Whether Confirm the document has to wait for a decision here. Asked under the document's lock. */
  async isLeft(document: DocumentRecord): Promise<boolean> {
    if (!asksToBePaid(decidedType(document))) return false;
    const stored = await this.payees.of(document.id);
    if (stored?.issuer === "VENDOR") return false;
    const { parties } = await this.paperOf(document);
    return this.rules.isLeft(stored?.issuer ?? null, parties);
  }

  /**
   * Hands a confirmed vendor's details to area 4, which holds the vendor's
   * payments when they differ from the stored ones (ADR 0050). It runs in the
   * confirm's transaction, so a document is never confirmed without its hold.
   * Null for a document that is no vendor's.
   */
  async reportConfirmed(
    actor: DocumentActor,
    document: DocumentRecord,
    request: DocumentRequest,
  ): Promise<{ vendorNo: string; check: PayeeCheck["outcome"] } | null> {
    const vendor = await this.payees.vendorOf(document);
    if (vendor === null) return null;
    const stored = await this.documents.extractionOf(document.id);
    const number = stored?.fields.find(({ key }) => key === "piNumber");
    const { outcome } = await this.holds.reportSealed(
      {
        vendorNo: vendor.vendorNo,
        details: vendor.sealed,
        source: "vendor-pi",
        sourceRef: number?.finalValue ?? document.id,
        changedByUserId: actor.userId,
      },
      byOf(actor, request),
      this.clock.now(),
    );
    return {
      vendorNo: vendor.vendorNo,
      check: outcome === "held" ? "differs" : outcome,
    };
  }

  private async decideInLock(
    actor: DocumentActor,
    id: string,
    body: DocumentPayeeDecisionBody,
    vendor: KnownVendor | null,
    request: DocumentRequest,
  ): Promise<Outcome<DocumentRecord>> {
    const locked = await this.runner.lockedForReview(id);
    if ("ok" in locked) return locked;
    if (!asksToBePaid(decidedType(locked))) return refuse("payee_not_asked");
    const paper = await this.paperOf(locked);
    const next = this.judged(body, vendor, paper);
    // The same decision again: answered as it stands, whatever version they saw, and written once.
    if (next.ok && isSame(await this.payees.of(id), next.payee)) {
      return done(locked);
    }
    if (locked.version !== body.documentVersion) return refuse("stale");
    if (!next.ok) return next;

    await this.payees.save(id, {
      ...next.payee,
      decidedById: actor.userId,
      decidedAt: this.clock.now(),
    });
    await this.documents.bumpVersion(id);
    await this.filing.refresh(id);
    const after = await this.documents.findById(id);
    if (after === null) throw vanished();
    const check = await this.checkOf(next.payee.vendor);
    await this.auditor.decided(
      actor,
      {
        documentId: id,
        documentVersion: after.version,
        issuer: next.payee.issuer,
        suggested: this.rules.suggested(paper.parties),
        vendorNo: next.payee.vendor?.vendorNo ?? null,
        notes: next.notes,
        check: check?.outcome ?? null,
      },
      request,
    );
    return done(after);
  }

  /** What a person sent, against the paper itself. */
  private judged(
    body: DocumentPayeeDecisionBody,
    vendor: KnownVendor | null,
    paper: Paper,
  ): NewPayee | Refusal {
    if (body.issuer === "OWN") {
      return this.rules.mayBeOurs(paper.parties)
        ? { ok: true, payee: { issuer: "OWN", vendor: null }, notes: null }
        : refuse("made_out_to_us");
    }
    if (vendor === null) return refuse("vendor_not_found");
    const judged = this.rules.judge(body.details, paper.box);
    if (!judged.ok) {
      const [first] = judged.problems;
      if (first === undefined) throw new RangeError("Refused for no reason.");
      return refuse(first.code, {
        details: judged.problems.map(({ key, code }) => ({
          path: `details.${key}`,
          message: code,
        })),
      });
    }
    return {
      ok: true,
      payee: {
        issuer: "VENDOR",
        vendor: {
          vendorNo: vendor.no,
          vendorName: vendor.name,
          ways: {
            bankAccountNo: body.details.bankAccountNo.how,
            swiftCode: body.details.swiftCode.how,
            iban: body.details.iban.how,
          },
          sealed: this.holds.seal(judged.raw),
        },
      },
      notes: judged.notes,
    };
  }

  /** The pages, and the customer a person decided or the reader read: either can name Spectra. */
  private async paperOf(document: DocumentRecord): Promise<Paper> {
    const box = this.reader.read(await this.documents.pagesOf(document.id));
    const stored = servesFields(document)
      ? await this.documents.extractionOf(document.id)
      : null;
    const namedUs = (stored?.fields ?? []).some(
      (field) =>
        MADE_OUT_TO.includes(field.key) &&
        namesSpectra(field.finalValue ?? field.value ?? ""),
    );
    return {
      box,
      parties: {
        ...box.parties,
        madeOutToUs: box.parties.madeOutToUs || namedUs,
      },
    };
  }

  private async checkOf(
    vendor: VendorPayee | null,
  ): Promise<PayeeCheck | null> {
    if (vendor === null) return null;
    const { outcome, differingFields } = await this.holds.compare(
      vendor.vendorNo,
      vendor.sealed,
    );
    return { outcome, differingFields: [...differingFields] };
  }

  private async viewOf(
    actor: DocumentActor,
    document: DocumentRecord,
  ): Promise<DocumentPayee> {
    const { box, parties } = await this.paperOf(document);
    const stored = await this.payees.of(document.id);
    const vendor = stored?.vendor ?? null;
    return {
      documentId: document.id,
      documentVersion: document.version,
      suggested: this.rules.suggested(parties),
      printedName: parties.payeeName,
      details: this.detailsOf(actor, box, vendor),
      decision:
        stored === null
          ? null
          : {
              issuer: stored.issuer,
              vendorNo: vendor?.vendorNo ?? null,
              vendorName: vendor?.vendorName ?? null,
              decidedAt: stored.decidedAt.toISOString(),
              decidedById: stored.decidedById,
            },
      left: this.rules.isLeft(stored?.issuer ?? null, parties),
      check: await this.checkOf(vendor),
      openHolds:
        vendor === null ? 0 : await this.holds.openHoldCount(vendor.vendorNo),
    };
  }

  /** Where each detail is printed, and the last four of what was given or read, for a role area 4 lets see them. */
  private detailsOf(
    actor: DocumentActor,
    box: PaymentBox,
    vendor: VendorPayee | null,
  ): PayeeDetail[] {
    const shown: SealedBankDetails =
      vendor?.sealed ??
      this.holds.seal(
        Object.fromEntries(
          BANK_DETAIL_KEYS.map((key) => [key, box.printedValue(key)]),
        ),
      );
    return box.details.map((detail) => {
      const lastFour = shown[detail.key]?.masked ?? null;
      return {
        key: detail.key,
        found: detail.found,
        page: detail.page,
        box: detail.box === null ? null : [...detail.box],
        segmentIds: [...detail.segmentIds],
        given: vendor?.ways[detail.key] ?? null,
        value:
          lastFour === null
            ? null
            : mask(
                BANK_HOLD_MASKING_RULES,
                actor.role,
                `bankHold.${detail.key}`,
                lastFour,
              ),
      };
    });
  }
}

/** The same paper, the same vendor and the same sealed details, given the same way. */
function isSame(
  stored: StoredPayee | null,
  next: Pick<StoredPayee, "issuer" | "vendor">,
): boolean {
  if (stored?.issuer !== next.issuer) return false;
  const before = stored.vendor;
  const after = next.vendor;
  if (before === null || after === null) return before === after;
  return (
    before.vendorNo === after.vendorNo &&
    BANK_DETAIL_KEYS.every(
      (key) =>
        before.ways[key] === after.ways[key] &&
        before.sealed[key]?.fingerprint === after.sealed[key]?.fingerprint,
    )
  );
}

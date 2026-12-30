import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { AuditService } from "../../audit/audit.service.js";
import { Database } from "../../database/database.js";
import type { ChangeInfo } from "./approval-setup.service.js";
import { BankHoldVerifiers } from "./bank-hold-verifiers.js";
import {
  BANK_HOLD_ENTITY,
  BankHoldRepository,
} from "./bank-hold.repository.js";
import {
  compareWithBaselines,
  digestOf,
  isBlank,
  maskedChanges,
  masksOf,
  scopeOf,
  type BankDetailSource,
} from "./domain/bank-comparison.js";
import {
  BankDetails,
  BankFingerprinter,
  type BankField,
  type RawBankDetails,
  type SealedBankDetails,
} from "./domain/bank-details.js";
import { blockedReasonOf } from "./domain/bank-hold-rules.js";

const BASELINE_ENTITY = "VendorBankBaseline";

export interface StoredBankAccount {
  /** The vendor's Business Central number. A vendor is never matched by name. */
  readonly vendorNo: string;
  /** Business Central's Vendor Bank Account code, such as "MAIN". */
  readonly accountCode: string;
  readonly details: RawBankDetails;
}

export interface ReportedBankDetails {
  /** The vendor's Business Central number. A vendor is never matched by name. */
  readonly vendorNo: string;
  readonly details: RawBankDetails;
  readonly source: BankDetailSource;
  /** The document number, or the change request, this came from. */
  readonly sourceRef: string;
  /**
   * Who edited the record, or confirmed the document's fields, from your stored
   * record, never a request body. Null only when no person did, such as a sync.
   * This person can neither verify nor clear the hold, nor pay the vendor.
   */
  readonly changedByUserId: string | null;
  /** For a record edit: the Vendor Bank Account it changed. */
  readonly accountCode?: string;
}

/** Details already sealed, such as the ones a decision keeps until its document is confirmed. */
export type ReportedSealedDetails = Omit<ReportedBankDetails, "details"> & {
  readonly details: SealedBankDetails;
};

/** What a document's details would be reported as now. Nothing is held by asking. */
export interface SealedComparison {
  readonly outcome: "match" | "no-details" | "differs";
  readonly differingFields: readonly BankField[];
}

export type BankDetailReport =
  | { readonly outcome: "match" }
  /** A document that carries no bank details at all. */
  | { readonly outcome: "no-details" }
  | {
      readonly outcome: "held";
      readonly holdId: string;
      readonly differingFields: readonly BankField[];
    };

export interface OpenBankHold {
  readonly holdId: string;
  readonly differingFields: readonly BankField[];
  readonly openedAt: Date;
  /** Why it cannot move, such as "needs a different Finance user". Else null. */
  readonly blockedReason: string | null;
}

/**
 * The interface areas 1 and 2 use for the bank-detail hold. Import
 * GovernanceModule and inject this service.
 *
 * - Area 1 calls `reportDetails` when a person confirms a vendor PI or invoice
 *   and when a record edit arrives, and `recordFirstSight` when it first meets
 *   a vendor. Full numbers cross only this in-process call, in memory.
 * - A decision made before its document is confirmed keeps what `seal` gives
 *   back, shows `compare`, and calls `reportSealed` at the confirm (#633).
 * - Area 2 calls `openHoldsFor` to show a hold, and
 *   `AuthorisationService.enforce` with the `vendorNo` before it pays.
 *
 * Verifying and clearing a hold are area 4's own routes.
 */
@Injectable()
export class BankDetailHoldService implements OnApplicationBootstrap {
  private readonly logger = new Logger(BankDetailHoldService.name);

  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(BankHoldRepository) private readonly holds: BankHoldRepository,
    @Inject(BankHoldVerifiers) private readonly verifiers: BankHoldVerifiers,
    @Inject(BankFingerprinter)
    private readonly fingerprinter: BankFingerprinter,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  onApplicationBootstrap(): void {
    if (this.fingerprinter.configured) return;
    this.logger.warn(
      "BANK_FINGERPRINT_KEY is not set: bank-detail comparisons will fail closed and every vendor change will be held.",
    );
  }

  /**
   * Stores the first sight of a Vendor Bank Account, from the record only.
   * Resolves to false, and changes nothing, when it is already stored: after
   * that the stored details move only when two people accept a change.
   */
  async recordBaseline(
    input: StoredBankAccount,
    by: ChangeInfo,
  ): Promise<boolean> {
    // Without a key a fingerprint is random, so storing one would make this
    // vendor differ for ever, even once a key is set.
    if (!this.fingerprinter.configured) return false;
    const { vendorNo, accountCode } = input;
    const sealed = BankDetails.from(input.details).seal(this.fingerprinter);
    return this.database.transaction(async () => {
      if (
        !(await this.holds.addBaselineIfAbsent(vendorNo, accountCode, sealed))
      ) {
        return false;
      }
      await this.audit.record({
        actor: by.actor,
        action: "governance.bank-baseline.recorded",
        entityType: BASELINE_ENTITY,
        entityId: `${vendorNo}/${accountCode}`,
        summary: `Stored bank details recorded for vendor ${vendorNo}`,
        changes: { vendorNo, accountCode, ...masksOf(sealed) },
        ip: by.ip,
        traceId: by.traceId,
      });
      return true;
    });
  }

  /** Whether any account of this vendor is stored, so that nobody reads its record for nothing. */
  async knowsVendor(vendorNo: string): Promise<boolean> {
    return (await this.holds.baselinesFor(vendorNo)).length > 0;
  }

  /**
   * Stores a vendor's accounts the first time the vendor is met, all of them
   * together. Once any is stored it changes nothing: an account that turns up
   * in the record later is a change, and only two people accept one of those.
   * Resolves to how many were stored.
   */
  async recordFirstSight(
    vendorNo: string,
    accounts: readonly Omit<StoredBankAccount, "vendorNo">[],
    by: ChangeInfo,
  ): Promise<number> {
    return this.database.transaction(async () => {
      await this.holds.lockVendor(vendorNo);
      if (await this.knowsVendor(vendorNo)) return 0;
      let stored = 0;
      for (const account of accounts) {
        if (await this.recordBaseline({ vendorNo, ...account }, by)) {
          stored += 1;
        }
      }
      return stored;
    });
  }

  /** Full numbers in, fingerprints and last-four masks out: the only form that may be stored. */
  seal(details: RawBankDetails): SealedBankDetails {
    return BankDetails.from(details).seal(this.fingerprinter);
  }

  /**
   * What reporting a document's details would find now, for a page to show
   * before anybody confirms the document. It writes nothing and holds nothing.
   */
  async compare(
    vendorNo: string,
    details: SealedBankDetails,
  ): Promise<SealedComparison> {
    if (isBlank(details)) return { outcome: "no-details", differingFields: [] };
    const { differingFields } = compareWithBaselines(
      details,
      await this.holds.baselinesFor(vendorNo),
      "carried-fields",
    );
    return {
      outcome: differingFields.length === 0 ? "match" : "differs",
      differingFields,
    };
  }

  /** As `reportSealed`, for details that arrive as full numbers. */
  async reportDetails(
    input: ReportedBankDetails,
    by: ChangeInfo,
    now: Date = new Date(),
  ): Promise<BankDetailReport> {
    return this.reportSealed(
      { ...input, details: this.seal(input.details) },
      by,
      now,
    );
  }

  /**
   * Compares details with what is stored, and holds the vendor's payments when
   * they differ. Details the same as an open hold's come back as that hold.
   * Safe to call inside your own transaction: the hold then commits with it.
   */
  async reportSealed(
    input: ReportedSealedDetails,
    by: ChangeInfo,
    now: Date = new Date(),
  ): Promise<BankDetailReport> {
    const { vendorNo, source, details: proposed } = input;
    const scope = scopeOf(source);
    if (scope === "carried-fields" && isBlank(proposed)) {
      return { outcome: "no-details" };
    }
    return this.database.transaction(async () => {
      await this.holds.lockVendor(vendorNo);
      const comparison = compareWithBaselines(
        proposed,
        await this.holds.baselinesFor(vendorNo),
        scope,
        input.accountCode,
      );
      const { differingFields } = comparison;
      if (differingFields.length === 0) return { outcome: "match" };

      const proposedDigest = digestOf(proposed);
      const already = await this.holds.findOpenByDigest(
        vendorNo,
        proposedDigest,
      );
      if (already) {
        return {
          outcome: "held",
          holdId: already.id,
          differingFields: already.differingFields,
        };
      }
      const beforeMasks = masksOf(comparison.before);
      const hold = await this.holds.insert({
        vendorNo,
        accountCode: comparison.accountCode,
        source,
        sourceRef: input.sourceRef,
        changedByUserId: input.changedByUserId,
        differingFields,
        beforeMasks,
        proposed,
        proposedDigest,
        openedAt: now,
      });
      await this.audit.record({
        actor: by.actor,
        action: "governance.bank-hold.opened",
        entityType: BANK_HOLD_ENTITY,
        entityId: hold.id,
        summary: `Bank details for vendor ${vendorNo} differ from the record, so its payments are held`,
        changes: {
          vendorNo,
          accountCode: comparison.accountCode,
          source,
          sourceRef: input.sourceRef,
          changedByUserId: input.changedByUserId,
          differingFields: [...differingFields],
          ...maskedChanges(differingFields, beforeMasks, proposed),
        },
        ip: by.ip,
        traceId: by.traceId,
      });
      return { outcome: "held", holdId: hold.id, differingFields };
    });
  }

  /** How many holds are open on the vendor's payments, for a page that says only that. */
  async openHoldCount(vendorNo: string): Promise<number> {
    return (await this.holds.openHoldIdsFor(vendorNo)).length;
  }

  /** The vendor's open holds, oldest first. Empty when its payments are free. */
  async openHoldsFor(vendorNo: string): Promise<OpenBankHold[]> {
    const holds = await this.holds.openHoldsFor(vendorNo);
    if (holds.length === 0) return [];
    const verifiers = await this.verifiers.all();
    return holds.map((hold) => ({
      holdId: hold.id,
      differingFields: hold.differingFields,
      openedAt: hold.openedAt,
      blockedReason: blockedReasonOf(
        {
          status: hold.status,
          changedByUserId: hold.changedByUserId,
          latestOutcome: hold.verifications.at(-1)?.outcome ?? null,
        },
        verifiers,
      ),
    }));
  }
}

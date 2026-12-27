import { Inject, Injectable } from "@nestjs/common";
import {
  asksToBePaid,
  payeeDetailWaySchema,
  payeeIssuerSchema,
  type BankDetailKey,
  type PayeeDetailWay,
  type PayeeIssuer,
} from "@orderpilot/shared";
import { z } from "zod";
import { Database } from "../../database/database.js";
import { Prisma } from "../../generated/prisma/client.js";
import type { SealedBankDetails } from "../governance/domain/bank-details.js";
import { sealedBankDetailsSchema } from "../governance/domain/sealed-bank-details.js";
import type { DocumentRecord } from "./document-types.js";

/** A vendor's part of a decision: who it is, how each detail was given, and the details sealed. */
export interface VendorPayee {
  readonly vendorNo: string;
  /** Its name when the decision was made, to show. Never matched on. */
  readonly vendorName: string;
  readonly ways: Readonly<Record<BankDetailKey, PayeeDetailWay>>;
  /** Fingerprints and last-four masks (ADR 0050): never a number. */
  readonly sealed: SealedBankDetails;
}

/** What a person decided about who a document asks to be paid. */
export interface StoredPayee {
  readonly issuer: PayeeIssuer;
  /** Set exactly when the paper is a vendor's. */
  readonly vendor: VendorPayee | null;
  readonly decidedById: string;
  readonly decidedAt: Date;
}

const waysSchema = z.object({
  bankAccountNo: payeeDetailWaySchema,
  swiftCode: payeeDetailWaySchema,
  iban: payeeDetailWaySchema,
});

/**
 * The only place the DocumentPayee table is read or written, but for the erase
 * of a document's content, which takes the row with the rest. It reads and
 * writes through `Database.client`, so inside a transaction it is part of it.
 */
@Injectable()
export class DocumentPayeeRepository {
  constructor(@Inject(Database) private readonly database: Database) {}

  async of(documentId: string): Promise<StoredPayee | null> {
    const row = await this.database.client.documentPayee.findUnique({
      where: { documentId },
    });
    if (row === null) return null;
    const { vendorNo, vendorName } = row;
    return {
      issuer: payeeIssuerSchema.parse(row.issuer),
      vendor:
        vendorNo === null || vendorName === null
          ? null
          : {
              vendorNo,
              vendorName,
              ways: waysSchema.parse(row.ways),
              sealed: sealedBankDetailsSchema.parse(row.sealed),
            },
      decidedById: row.decidedById,
      decidedAt: row.decidedAt,
    };
  }

  /**
   * The vendor to act on, or null. A decision counts only while the decided
   * type is one that asks to be paid: it stays stored when a person changes the
   * type, as the fields do, and counts again when they change it back.
   */
  async vendorOf(
    document: Pick<DocumentRecord, "id" | "classification">,
  ): Promise<VendorPayee | null> {
    if (!asksToBePaid(document.classification?.decidedType ?? null)) {
      return null;
    }
    return (await this.of(document.id))?.vendor ?? null;
  }

  /** Writes a decision over the one before it. Call it under the document's lock. */
  async save(documentId: string, payee: StoredPayee): Promise<void> {
    const { vendor } = payee;
    const columns = {
      issuer: payee.issuer,
      vendorNo: vendor?.vendorNo ?? null,
      vendorName: vendor?.vendorName ?? null,
      ways: vendor === null ? Prisma.DbNull : { ...vendor.ways },
      sealed: vendor === null ? Prisma.DbNull : asJson(vendor.sealed),
      decidedById: payee.decidedById,
      decidedAt: payee.decidedAt,
    };
    await this.database.client.documentPayee.upsert({
      where: { documentId },
      create: { documentId, ...columns },
      update: columns,
    });
  }
}

/** Prisma's Json input takes plain object types, so the readonly ones are copied field by field. */
function asJson({ bankAccountNo, swiftCode, iban }: SealedBankDetails) {
  const plain = (field: SealedBankDetails[BankDetailKey]) =>
    field === null
      ? null
      : { fingerprint: field.fingerprint, masked: field.masked };
  return {
    bankAccountNo: plain(bankAccountNo),
    swiftCode: plain(swiftCode),
    iban: plain(iban),
  };
}

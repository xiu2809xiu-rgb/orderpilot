import { createHash } from "node:crypto";
import { Inject, Injectable, Logger } from "@nestjs/common";
import {
  classifiedDocumentTypeSchema,
  payeeIssuerSchema,
  ROLE_LABELS,
  type AuditPackLeftOut,
  type ClassifiedDocumentType,
  type DocumentKind,
} from "@orderpilot/shared";
import type { Period } from "../../common/period.js";
import { UserRepository } from "../../users/user.repository.js";
import { OrderMasking } from "../orders/domain/order-masking.js";
import {
  DocumentPackRepository,
  type LooseWhere,
  type PackRow,
} from "./document-pack.repository.js";
import { DocumentStore } from "./document-store.js";
import type { DocumentActor } from "./document-types.js";
import { kindOfObjectKey } from "./domain/allowed-types.js";
import { DocumentFileGate } from "./domain/document-file-gate.js";
import { isInPackScope, isInScope } from "./domain/document-scope.js";
import {
  canSeeVendorAccount,
  mayShowVendorAccount,
} from "./domain/vendor-account-rule.js";

/** Who checked a stored paper: its fields, or only what kind of paper it is. */
export interface PackCheck {
  /** "Mei Tan, Support". */
  readonly by: string;
  readonly at: Date;
  readonly typeOnly: boolean;
}

/** One stored paper of an audit pack. */
export interface PackDocument {
  readonly id: string;
  /** The order it was made into or attached to. */
  readonly orderNo: string | null;
  readonly cameIn: Date;
  /** Null when it has not been read, and for a paper of another sign-in, of which nothing more is said. */
  readonly type: ClassifiedDocumentType | null;
  readonly number: string | null;
  readonly checked: PackCheck | null;
  /** Its file, or why it may not go in. */
  readonly file: StoredFile | { readonly leftOut: AuditPackLeftOut };
}

export interface StoredFile {
  readonly kind: DocumentKind;
  readonly byteSize: number;
  readonly objectKey: string;
  readonly sha256: string;
}

/**
 * The stored papers of an audit pack, and their files (P-94, ADR 0131). A file
 * leaves by the same rules as one that is opened alone: the price rule, the
 * state and the hash (ADR 0077). Only the scope is wider, because
 * `auditPacks.build` stands for the papers of the company, and so one rule is
 * added: a colleague's paper that may show a vendor's bank account goes to a
 * role that sees it in the vendor's record, and to no other.
 */
@Injectable()
export class DocumentPackService {
  private readonly logger = new Logger(DocumentPackService.name);
  private readonly masking = new OrderMasking();
  private readonly gate = new DocumentFileGate();

  constructor(
    @Inject(DocumentPackRepository)
    private readonly documents: DocumentPackRepository,
    @Inject(DocumentStore) private readonly store: DocumentStore,
    @Inject(UserRepository) private readonly users: UserRepository,
  ) {}

  /** What hangs on these orders, whoever stored it. */
  async ofOrders(
    actor: DocumentActor,
    orderNos: readonly string[],
  ): Promise<readonly PackDocument[]> {
    return this.described(actor, await this.documents.ofOrders(orderNos));
  }

  /** The papers of a customer, a vendor or a time that hang on none of these orders. */
  async loose(
    actor: DocumentActor,
    where: LooseWhere,
    orderNos: readonly string[],
  ): Promise<readonly PackDocument[]> {
    const rows = await this.documents.loose(actor, where, orderNos);
    return this.described(actor, rows);
  }

  ordersWithPapers(period: Period): Promise<readonly string[]> {
    return this.documents.ordersWithPapers(period);
  }

  /** The bytes of a stored file, or null when they are gone or are no longer the ones that came in. */
  async read(
    { id, file }: { readonly id: string; readonly file: StoredFile },
    traceId: string,
  ): Promise<Uint8Array | null> {
    const bytes = await this.store.read(file.objectKey);
    if (
      bytes !== null &&
      createHash("sha256").update(bytes).digest("hex") === file.sha256
    ) {
      return bytes;
    }
    this.logger.error(
      {
        traceId,
        documentId: id,
        errorName:
          bytes === null ? "MissingDocumentObject" : "DocumentObjectChanged",
      },
      "A stored document could not go into an audit pack",
    );
    return null;
  }

  private async described(
    actor: DocumentActor,
    rows: readonly PackRow[],
  ): Promise<readonly PackDocument[]> {
    const checkers = rows
      .filter((row) => isInPackScope(row, actor))
      .flatMap((row) => checkOf(row)?.userId ?? []);
    const people = new Map(
      (await this.users.findRefsByIds([...new Set(checkers)])).map((user) => [
        user.id,
        `${user.displayName}, ${ROLE_LABELS[user.role]}`,
      ]),
    );
    return rows.map((row) => this.describe(actor, row, people));
  }

  private describe(
    actor: DocumentActor,
    row: PackRow,
    people: ReadonlyMap<string, string>,
  ): PackDocument {
    const orderNo = row.filing?.orderNo ?? null;
    if (!isInPackScope(row, actor)) {
      return {
        id: row.id,
        orderNo,
        cameIn: row.createdAt,
        type: null,
        number: null,
        checked: null,
        file: { leftOut: "OTHER_SIGN_IN" },
      };
    }
    const check = checkOf(row);
    const type =
      classifiedDocumentTypeSchema.safeParse(row.filing?.docType).data ?? null;
    return {
      id: row.id,
      orderNo,
      cameIn: row.createdAt,
      type,
      // A customer's PO goes by its PO number. Every other paper only quotes one.
      number:
        (type === "CUSTOMER_PO" ? row.filing?.poNo : row.filing?.documentNo) ??
        null,
      checked: check && {
        // A person is switched off, never deleted, so a missing one is a fault of the data and not a reason to fail.
        by: people.get(check.userId) ?? "Somebody no longer known",
        at: check.at,
        typeOnly: check.typeOnly,
      },
      file: this.fileOf(actor, row, type, orderNo),
    };
  }

  private fileOf(
    actor: DocumentActor,
    row: PackRow,
    docType: ClassifiedDocumentType | null,
    orderNo: string | null,
  ): PackDocument["file"] {
    if (!this.masking.canSeeAmount(actor.role)) return { leftOut: "PRICES" };
    const kind = kindOfObjectKey(row.objectKey);
    const readable = this.gate.canServe({
      status: row.status,
      // The gate asks whether the pages are stored, not how many there are.
      counts:
        row.pageCount === null
          ? null
          : { pages: row.pageCount, segments: 0, characters: 0, hidden: 0 },
      objectDeletedAt: row.objectDeletedAt,
    });
    if (!readable || kind === undefined) return { leftOut: "NOT_READ" };
    if (
      !isInScope(row, actor) &&
      !canSeeVendorAccount(actor.role) &&
      mayShowVendorAccount({
        issuer: payeeIssuerSchema.safeParse(row.payee?.issuer).data ?? null,
        settledType: checkOf(row) === null ? null : docType,
        orderNo,
      })
    ) {
      return { leftOut: "BANK_DETAILS" };
    }
    return {
      kind,
      byteSize: row.byteSize,
      objectKey: row.objectKey,
      sha256: row.sha256,
    };
  }
}

/** The confirmation of the document, or else the decision on its type: an air waybill has no fields to confirm. */
function checkOf(
  row: PackRow,
): { userId: string; at: Date; typeOnly: boolean } | null {
  if (row.confirmedById !== null && row.confirmedAt !== null) {
    return { userId: row.confirmedById, at: row.confirmedAt, typeOnly: false };
  }
  const { decidedById = null, decidedAt = null } = row.classification ?? {};
  return decidedById !== null && decidedAt !== null
    ? { userId: decidedById, at: decidedAt, typeOnly: true }
    : null;
}

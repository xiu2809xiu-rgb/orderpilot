import {
  documentFieldId,
  type ClassifiedDocumentType,
  type ConfirmedDocumentField,
  type ConfirmedDocumentLine,
  type DocumentConfirmedData,
  type DocumentFieldKey,
} from "@orderpilot/shared";
import type { DocumentRecord } from "../document-types.js";
import { keptLineIndexes, type ReadLines } from "./kept-lines.js";
import type { StoredField } from "./review/review-view.js";

/** The type to act on. A document with no type row was only ever read as a customer PO. */
export function decidedTypeOf(
  document: Pick<DocumentRecord, "classification">,
): ClassifiedDocumentType {
  return document.classification?.decidedType ?? "CUSTOMER_PO";
}

/** What was read from the document and decided by a person. */
export interface DecidedValues extends ReadLines {
  readonly fields: readonly StoredField[];
}

/** Everything the event says, read under the document's lock once it is confirmed. */
export interface ConfirmedFacts {
  readonly document: Pick<
    DocumentRecord,
    "id" | "version" | "confirmedAt" | "confirmedById" | "classification"
  >;
  /** The order it names at this moment: the one made from it, or the one it is attached to. */
  readonly orderNo: string | null;
  /** The vendor whose paper it is, or null: our own papers and a customer's PO. */
  readonly vendorNo: string | null;
  /** Null for a type whose fields nobody reads yet, whatever an earlier type left behind. */
  readonly values: DecidedValues | null;
}

/**
 * A confirmed document as `document.confirmed` tells it (ADR 0087, ADR 0111):
 * the values a person decided for the lines they kept. A confirm leaves no
 * kept field without one, so a missing value here is a fault. It throws, and
 * the confirm it is part of rolls back.
 *
 * The item No. of each line is not known yet. Finding it asks master data, and
 * the person who pressed Confirm does not wait for that.
 */
export class ConfirmedDocument {
  dataOf(facts: ConfirmedFacts): DocumentConfirmedData {
    const { document, values } = facts;
    if (document.confirmedAt === null || document.confirmedById === null) {
      throw new RangeError("Only a confirmed document can be told of.");
    }
    return {
      documentId: document.id,
      documentType: decidedTypeOf(document),
      documentVersion: document.version,
      confirmedAt: document.confirmedAt.toISOString(),
      confirmedById: document.confirmedById,
      orderNo: facts.orderNo,
      vendorNo: facts.vendorNo,
      ...(values === null
        ? { currency: null, lines: [], fields: [] }
        : this.valuesOf(values)),
    };
  }

  private valuesOf(
    values: DecidedValues,
  ): Pick<DocumentConfirmedData, "currency" | "lines" | "fields"> {
    const kept = keptLineIndexes(values);
    const fields = values.fields
      .filter((f) => f.lineIndex === null || kept.includes(f.lineIndex))
      .map((field): ConfirmedDocumentField => {
        if (field.finalValue === null) {
          throw new RangeError(`The field ${field.id} has no final value.`);
        }
        return {
          id: field.id,
          key: field.key,
          finalValue: field.finalValue,
          readValue: field.value,
          confidence: field.confidence,
          reviewStatus: field.reviewStatus,
          page: field.page,
          box: field.box,
        };
      });
    const finals = new Map(fields.map((f) => [f.id, f.finalValue]));
    const final = (key: DocumentFieldKey, line: number | null) =>
      finals.get(documentFieldId(key, line)) ?? null;
    return {
      currency: final("currency", null),
      lines: kept.map((line) => this.lineOf(line, (key) => final(key, line))),
      fields,
    };
  }

  private lineOf(
    lineIndex: number,
    final: (key: DocumentFieldKey) => string | null,
  ): ConfirmedDocumentLine {
    const always = (key: DocumentFieldKey): string => {
      const value = final(key);
      if (value !== null) return value;
      throw new RangeError(`Line ${String(lineIndex)} has no ${key}.`);
    };
    return {
      lineIndex,
      partNumber: always("lines.partNumber"),
      itemNo: null,
      matchStatus: "UNMATCHED",
      quantity: always("lines.quantity"),
      unitPrice: final("lines.unitPrice"),
      amount: final("lines.amount"),
    };
  }
}

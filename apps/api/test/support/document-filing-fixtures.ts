import { createHash, randomUUID } from "node:crypto";
import type { DbClient } from "../../src/database/database.js";

export const FILING_USER = "00000000-0000-4000-8000-0000000000f1";
const FAMILY = "family:";

/** A live document row of the synthetic set. The hash is unique per name, so two names of one scope never collide on the unfinished-file index. */
export async function makeDocument(
  client: DbClient,
  name: string,
  over: {
    status?: "NEEDS_REVIEW" | "CONFIRMED" | "DELETED" | "REFUSED";
    /** For a test of an order that must not hang on chance. */
    id?: string;
    dedupeScope?: string;
  } = {},
): Promise<string> {
  const id = over.id ?? randomUUID();
  const deleted = over.status === "DELETED";
  const dedupeScope = over.dedupeScope ?? `user:${FILING_USER}`;
  await client.document.create({
    data: {
      id,
      fileName: `${name}.pdf`,
      byteSize: 1000,
      sha256: createHash("sha256").update(name).digest("hex"),
      objectKey: `documents/2026/12/${id}.pdf`,
      status: over.status ?? "NEEDS_REVIEW",
      attested: false,
      uploadedById: FILING_USER,
      dedupeScope,
      // The database holds a document of a demo sign-in to its family.
      ...(dedupeScope.startsWith(FAMILY)
        ? { sessionFamilyId: dedupeScope.slice(FAMILY.length) }
        : {}),
      ...(deleted
        ? {
            deletedAt: new Date("2026-12-25T00:00:00.000Z"),
            deleteReasonCode: "PERSON",
            deletedById: FILING_USER,
          }
        : {}),
    },
  });
  return id;
}

export interface FixtureField {
  readonly key: string;
  readonly value: string | null;
  readonly lineIndex?: number;
  readonly final?: {
    readonly status: "CONFIRMED" | "CORRECTED";
    readonly value: string;
  };
}

/** The extraction of a document with the given fields, as the fields job leaves it. */
export async function makeExtraction(
  client: DbClient,
  documentId: string,
  readAs: "CUSTOMER_PO" | "PROFORMA_INVOICE" | "SALES_INVOICE" | "PACKING_LIST",
  fields: readonly FixtureField[],
): Promise<void> {
  await client.documentExtraction.create({
    data: {
      documentId,
      runNo: 1,
      mock: true,
      model: "mock",
      promptVersion: "fixture/1",
      lineCount: 1,
      warnings: [],
      readAs,
      fields: {
        create: fields.map((field, position) => ({
          fieldId:
            field.lineIndex === undefined
              ? field.key
              : `${field.key}[${String(field.lineIndex)}]`,
          key: field.key,
          lineIndex: field.lineIndex ?? null,
          position,
          required: false,
          value: field.value,
          evidence: "exact",
          confidence: 0.95,
          reasons: [],
          segmentIds: [],
          ...(field.final === undefined
            ? {}
            : {
                reviewStatus: field.final.status,
                finalValue: field.final.value,
                reviewedById: FILING_USER,
                reviewedAt: new Date("2026-12-25T00:00:00.000Z"),
              }),
        })),
      },
    },
  });
}

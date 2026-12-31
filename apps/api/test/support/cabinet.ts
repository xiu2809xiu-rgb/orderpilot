import { randomBytes, randomUUID } from "node:crypto";
import {
  isReadable,
  type ClassifiedDocumentType,
  type DocumentStatus,
  type Role,
} from "@orderpilot/shared";
import { Database } from "../../src/database/database.js";
import { DocumentFilingService } from "../../src/modules/documents/document-filing.service.js";
import { demoSignIn, type Browser } from "./auth.js";
import {
  makeExtraction,
  type FixtureField,
} from "./document-filing-fixtures.js";
import { prismaOf } from "./documents.js";
import type { TestApp } from "./test-app.js";

/** A demo visitor, and what the documents of that sign-in are stored under. */
export interface Visitor {
  readonly browser: Browser;
  readonly userId: string;
  readonly familyId: string;
}

/** Signs a new visitor in. The newest sign-in of all is theirs, because the tests of a file take turns. */
export async function visitorOf(t: TestApp, role: Role): Promise<Visitor> {
  const browser = await demoSignIn(t, role);
  const { userId, familyId } = await prismaOf(t).refreshToken.findFirstOrThrow({
    orderBy: { createdAt: "desc" },
  });
  return { browser, userId, familyId };
}

/** A document as it lies in the cabinet: what was read from it, and how it was stored. */
export interface CabinetDocument {
  readonly fileName: string;
  /** Unread without one. */
  readonly type?: ClassifiedDocumentType;
  /** Header and total fields by their key, as they are printed. */
  readonly fields?: Readonly<Record<string, string>>;
  readonly parts?: readonly string[];
  /** True when a person has confirmed every field. */
  readonly confirmed?: boolean;
  readonly status?: DocumentStatus;
  /** The order made from it. */
  readonly orderNo?: string;
  readonly minutesAgo?: number;
  /** The visitor when it is left out. */
  readonly storedBy?: string;
  /** True when it was stated to be synthetic demo data. Spark is told of no other. */
  readonly attested?: boolean;
}

/**
 * Stores a document for a visitor and has the app's own writer file it, so a
 * test searches what a real document would be filed under. Returns its id.
 */
export async function putInCabinet(
  t: TestApp,
  visitor: Visitor,
  document: CabinetDocument,
): Promise<string> {
  const id = randomUUID();
  const status = document.status ?? "NEEDS_REVIEW";
  const uploadedById = document.storedBy ?? visitor.userId;
  const attested = document.attested ?? false;
  const createdAt = new Date(Date.now() - (document.minutesAgo ?? 1) * 60_000);
  await prismaOf(t).document.create({
    data: {
      id,
      fileName: document.fileName,
      byteSize: 1234,
      sha256: randomBytes(32).toString("hex"),
      objectKey: `documents/2026/12/${id}.pdf`,
      status,
      attested,
      attestedById: attested ? uploadedById : null,
      uploadedById,
      sessionFamilyId: visitor.familyId,
      dedupeScope: `family:${visitor.familyId}`,
      createdAt,
      orderNo: document.orderNo ?? null,
      ...(status === "CONFIRMED"
        ? { confirmedAt: new Date(), confirmedById: uploadedById }
        : {}),
    },
  });
  if (document.type !== undefined) await readAs(t, id, document.type, document);
  const filings = t.app.get(DocumentFilingService);
  await t.app.get(Database).transaction(() => filings.refresh(id));
  return id;
}

async function readAs(
  t: TestApp,
  documentId: string,
  type: ClassifiedDocumentType,
  { fields = {}, parts = [], confirmed = false }: CabinetDocument,
): Promise<void> {
  if (!isReadable(type)) {
    // Nobody reads the fields of an AWB: the type is all that is known of it.
    await prismaOf(t).documentClassification.create({
      data: {
        documentId,
        runNo: 1,
        mock: true,
        model: "mock",
        promptVersion: "fixture/1",
        type,
        certainty: "clear",
        confidence: 0.95,
        reasons: [],
        evidence: "exact",
        segmentIds: [],
      },
    });
    return;
  }
  const field = (key: string, value: string): FixtureField => ({
    key,
    value,
    ...(confirmed ? { final: { status: "CONFIRMED", value } } : {}),
  });
  await makeExtraction(prismaOf(t), documentId, type, [
    ...Object.entries(fields).map(([key, value]) => field(key, value)),
    ...parts.map((part, lineIndex) => ({
      ...field("lines.partNumber", part),
      lineIndex,
    })),
  ]);
}

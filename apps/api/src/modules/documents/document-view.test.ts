import { describe, expect, it } from "vitest";
import { classificationViewOf, toListRow, toView } from "./document-view.js";
import type {
  DocumentListRecord,
  DocumentRecord,
  StoredClassification,
} from "./document-types.js";

const record = (
  overrides: Partial<DocumentListRecord>,
): DocumentListRecord => ({
  id: "0198f2c8-0000-7000-8000-000000000001",
  fileName: "po.pdf",
  byteSize: 1234,
  objectKey: "documents/2026/12/a.pdf",
  status: "NEEDS_REVIEW",
  createdAt: new Date("2026-12-17T04:00:00.000Z"),
  ...overrides,
});

describe("toListRow", () => {
  it("maps the six fields of a row", () => {
    expect(toListRow(record({}))).toEqual({
      id: "0198f2c8-0000-7000-8000-000000000001",
      name: "po.pdf",
      kind: "pdf",
      byteSize: 1234,
      state: "needs_review",
      createdAt: "2026-12-17T04:00:00.000Z",
    });
  });

  it("reads jpeg from a .jpg key and null from an unknown extension", () => {
    expect(
      toListRow(record({ objectKey: "documents/2026/12/a.jpg" })).kind,
    ).toBe("jpeg");
    expect(
      toListRow(record({ objectKey: "documents/2026/12/a.exe" })).kind,
    ).toBeNull();
  });

  it("takes the kind from the key, never from the person's file name", () => {
    expect(toListRow(record({ fileName: "x.csv" })).kind).toBe("pdf");
  });

  it("throws for a deleted upload, so a broken query fails loudly", () => {
    expect(() => toListRow(record({ status: "DELETED" }))).toThrow(
      "A deleted upload reached the list",
    );
  });
});

const NOW = new Date("2026-12-17T04:00:00.000Z");
const stored = (
  over: Partial<StoredClassification> = {},
): StoredClassification => ({
  runNo: 1,
  mock: true,
  model: "mock-llm-1",
  promptVersion: "classify-document/1",
  type: "PACKING_LIST",
  certainty: "clear",
  confidence: 0.95,
  reasons: ["found_where_pointed"],
  unknownReasons: false,
  evidence: "exact",
  segmentIds: ["s1"],
  page: 1,
  box: [0.1, 0.1, 0.2, 0.02],
  createdAt: NOW,
  decidedType: null,
  decidedById: null,
  decidedAt: null,
  ...over,
});

describe("classificationViewOf", () => {
  it("is null for a document with no type row", () => {
    expect(classificationViewOf(null)).toBeNull();
  });

  it("answers the reader's type and where it is printed, with no decision while it is a draft", () => {
    expect(classificationViewOf(stored())).toEqual({
      type: "PACKING_LIST",
      confidence: 0.95,
      uncertain: false,
      reasons: ["found_where_pointed"],
      mustBeChosen: false,
      page: 1,
      box: [0.1, 0.1, 0.2, 0.02],
      segmentIds: ["s1"],
      reader: {
        mock: true,
        model: "mock-llm-1",
        promptVersion: "classify-document/1",
        readAt: NOW.toISOString(),
      },
      decision: null,
    });
  });

  it("shows the decision beside the reader's type, never over it", () => {
    const view = classificationViewOf(
      stored({
        decidedType: "SALES_INVOICE",
        decidedById: "0198f2c8-0000-7000-8000-000000000002",
        decidedAt: NOW,
      }),
    );
    expect(view?.type).toBe("PACKING_LIST");
    expect(view?.decision).toEqual({
      type: "SALES_INVOICE",
      decidedAt: NOW.toISOString(),
      decidedById: "0198f2c8-0000-7000-8000-000000000002",
    });
  });

  it.each([
    ["hidden_text", ["hidden_text"], false],
    ["instruction_text", ["instruction_text"], false],
    ["an unknown reason", [], true],
  ] as const)(
    "says the type must be chosen for %s",
    (_why, reasons, unknownReasons) => {
      expect(
        classificationViewOf(stored({ reasons, unknownReasons }))?.mustBeChosen,
      ).toBe(true);
    },
  );

  it("works out uncertain from the confidence", () => {
    expect(classificationViewOf(stored({ confidence: 0.89 }))?.uncertain).toBe(
      true,
    );
  });
});

describe("toView", () => {
  const document = {
    id: "0198f2c8-0000-7000-8000-000000000001",
    fileName: "po.pdf",
    byteSize: 10,
    sha256: "a".repeat(64),
    status: "NEEDS_REVIEW",
    attested: true,
    createdAt: NOW,
    reasonCode: null,
    traceId: null,
    objectDeletedAt: null,
    counts: { pages: 1, segments: 1, characters: 1, hidden: 0 },
    retryCount: 0,
    readStartedAt: NOW,
    readFinishedAt: NOW,
    fieldsStartedAt: NOW,
    fieldsFinishedAt: NOW,
    visionPages: null,
    visionPagesRead: 0,
    version: 4,
    classification: stored(),
    readAs: null,
    orderNo: "SO-20261224-0001",
  } as unknown as DocumentRecord;

  it("carries the version, the type, whether fields were read and the type step", () => {
    const view = toView(document);
    expect(view.documentVersion).toBe(4);
    expect(view.fieldsRead).toBe(false);
    expect(view.fieldsReadAs).toBeNull();
    expect(view.orderNo).toBe("SO-20261224-0001");
    expect(view.classification?.type).toBe("PACKING_LIST");
    expect(view.steps.map((step) => `${step.key}:${step.state}`)).toEqual([
      "stored:done",
      "read:done",
      "type:done",
    ]);
    expect(view.steps[2]?.finishedAt).toBe(NOW.toISOString());
  });

  it("has no type and no type step for a document read before A-1", () => {
    const view = toView({
      ...document,
      classification: null,
      readAs: "CUSTOMER_PO",
    });
    expect(view.classification).toBeNull();
    expect(view.fieldsRead).toBe(true);
    expect(view.fieldsReadAs).toBe("CUSTOMER_PO");
    expect(view.steps.map((step) => step.key)).toEqual([
      "stored",
      "read",
      "fields",
    ]);
  });
});

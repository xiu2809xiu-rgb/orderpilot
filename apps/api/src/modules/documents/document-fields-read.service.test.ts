import { describe, expect, it, vi } from "vitest";
import {
  ConflictError,
  DomainError,
  NotFoundError,
} from "../../common/domain-error.js";
import type { DocumentAuditor } from "./document-auditor.js";
import type { DocumentReviewAuditor } from "./document-review-auditor.js";
import { DocumentFieldsReadService } from "./document-fields-read.service.js";
import type { DocumentActor, DocumentRecord } from "./document-types.js";
import type {
  DocumentRepository,
  StoredExtraction,
} from "./document.repository.js";

const ID = "0198a3c2-4b1e-7c4a-9f10-2d3e4f5a6b7c";
const USER = "0198a3c2-4b1e-7c4a-9f10-000000000001";
const NOW = new Date("2026-12-14T08:00:00.000Z");
const REQUEST = { ip: "10.0.0.1", traceId: "trace-r" };

const actor = (over: Partial<DocumentActor> = {}): DocumentActor => ({
  userId: USER,
  role: "SUPPORT",
  displayName: "Sam Support",
  demo: false,
  sessionId: "s1",
  ...over,
});

const extraction: StoredExtraction = {
  readAs: "CUSTOMER_PO",
  runNo: 1,
  mock: true,
  model: "mock-llm-1",
  promptVersion: "extract-po/3",
  lineCount: 1,
  warnings: ["lines_do_not_add_up"],
  createdAt: NOW,
  droppedLines: [],
  fields: [
    {
      id: "poNumber",
      key: "poNumber",
      group: "header",
      lineIndex: null,
      required: true,
      value: "QB-1001",
      printed: "QB-1001",
      claimed: null,
      evidence: "exact",
      segmentIds: ["s3"],
      page: 1,
      box: [0.08, 0.1, 0.1, 0.02],
      confidence: 0.93,
      uncertain: false,
      reasons: ["found_where_pointed"],
      reviewStatus: "PENDING",
      finalValue: null,
      reviewedById: null,
      reviewedAt: null,
      fieldVersion: 1,
    },
  ],
};

function setup(
  options: {
    document?: Partial<DocumentRecord> | null;
    extraction?: StoredExtraction | null;
  } = {},
) {
  const document =
    options.document === null
      ? null
      : ({
          id: ID,
          dedupeScope: `user:${USER}`,
          status: "NEEDS_REVIEW",
          version: 3,
          confirmedAt: null,
          confirmedById: null,
          orderNo: "SO-20261224-0001",
          deletedAt: null,
          deletedById: null,
          deleteReasonCode: null,
          classification: null,
          readAs: "CUSTOMER_PO",
          ...options.document,
        } as DocumentRecord);
  const repository = {
    findById: vi.fn(() => Promise.resolve(document)),
    pagesOf: vi.fn(() => Promise.resolve([])),
    extractionOf: vi.fn(() =>
      Promise.resolve(
        options.extraction === undefined ? extraction : options.extraction,
      ),
    ),
  };
  const auditor = { fieldsRefused: vi.fn(() => Promise.resolve()) };
  const reviewAuditor = { refused: vi.fn(() => Promise.resolve()) };
  const service = new DocumentFieldsReadService(
    repository as unknown as DocumentRepository,
    auditor as unknown as DocumentAuditor,
    reviewAuditor as unknown as DocumentReviewAuditor,
  );
  return { service, repository, auditor, reviewAuditor };
}

describe("DocumentFieldsReadService.fields", () => {
  it("answers the reader, the lines, the warnings and the fields in the order stored", async () => {
    const t = setup();
    expect(await t.service.fields(actor(), ID, REQUEST)).toEqual({
      classification: null,
      documentId: ID,
      status: "NEEDS_REVIEW",
      documentVersion: 3,
      confirmedAt: null,
      confirmedById: null,
      orderNo: "SO-20261224-0001",
      lineStates: [{ lineIndex: 0, dropped: false }],
      reader: {
        mock: true,
        model: "mock-llm-1",
        promptVersion: "extract-po/3",
        readAt: NOW.toISOString(),
      },
      lines: 1,
      warnings: ["lines_do_not_add_up"],
      modelRead: null,
      fields: [
        {
          id: "poNumber",
          key: "poNumber",
          group: "header",
          lineIndex: null,
          required: true,
          value: "QB-1001",
          printed: "QB-1001",
          claimed: null,
          evidence: "exact",
          segmentIds: ["s3"],
          page: 1,
          box: [0.08, 0.1, 0.1, 0.02],
          confidence: 0.93,
          uncertain: false,
          reasons: ["found_where_pointed"],
          review: {
            status: "PENDING",
            finalValue: null,
            reviewedAt: null,
            fieldVersion: 1,
            mustBeTyped: false,
            clearedReasons: [],
          },
        },
      ],
    });
  });

  it.each(["WAREHOUSE", "LOGISTICS"] as const)(
    "refuses %s with 403 and writes its audit row before any database read",
    async (role) => {
      const t = setup();
      await expect(
        t.service.fields(actor({ role }), ID, REQUEST),
      ).rejects.toBeInstanceOf(DomainError);
      expect(t.auditor.fieldsRefused).toHaveBeenCalledTimes(1);
      expect(t.repository.findById).not.toHaveBeenCalled();
      expect(t.repository.extractionOf).not.toHaveBeenCalled();
    },
  );

  it("gives an unknown id and someone else's document the same 404", async () => {
    const unknown = setup({ document: null });
    await expect(
      unknown.service.fields(actor(), ID, REQUEST),
    ).rejects.toBeInstanceOf(NotFoundError);
    const other = setup({ document: { dedupeScope: "user:somebody-else" } });
    await expect(
      other.service.fields(actor(), ID, REQUEST),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(other.repository.extractionOf).not.toHaveBeenCalled();
    // Each is written every time, with its own reason: a probe is never sampled.
    expect(unknown.reviewAuditor.refused).toHaveBeenCalledWith(
      expect.anything(),
      ID,
      "not_found",
      "fields.read",
      REQUEST,
    );
    expect(other.reviewAuditor.refused).toHaveBeenCalledWith(
      expect.anything(),
      ID,
      "out_of_scope",
      "fields.read",
      REQUEST,
    );
  });

  it("answers 409 when no fields are stored", async () => {
    const t = setup({ extraction: null });
    await expect(t.service.fields(actor(), ID, REQUEST)).rejects.toBeInstanceOf(
      ConflictError,
    );
  });
});

describe("DocumentFieldsReadService.fieldsOf and the type (A-1, S18)", () => {
  const typed = (type: string, decidedType: string | null) =>
    ({
      type,
      decidedType,
      reasons: [],
      segmentIds: [],
      box: null,
      confidence: 0.95,
      createdAt: new Date("2026-12-14T08:00:00.000Z"),
      decidedById: decidedType === null ? null : USER,
      decidedAt:
        decidedType === null ? null : new Date("2026-12-14T08:01:00.000Z"),
    }) as unknown as DocumentRecord["classification"];

  it("answers no fields while the type to act on is not a customer PO, and the extraction for a customer PO", async () => {
    for (const [type, decided, served] of [
      ["CUSTOMER_PO", null, true],
      ["OTHER", "CUSTOMER_PO", true],
      ["CUSTOMER_PO", "OTHER", false],
      ["PACKING_LIST", null, false],
      ["CUSTOMER_PO", "CUSTOMER_PO", true],
    ] as const) {
      const t = setup({
        document: { classification: typed(type, decided) },
      });
      const document = await t.repository.findById();
      if (document === null) throw new Error("no document");
      const found = await t.service.fieldsOf(document);
      expect(found === null, `${type} decided ${String(decided)}`).toBe(
        !served,
      );
    }
  });

  it("answers 409 on the fields route for such a document, and leaves the stored fields in place", async () => {
    const t = setup({
      document: { classification: typed("CUSTOMER_PO", "AWB") },
    });
    await expect(t.service.fields(actor(), ID, REQUEST)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(t.repository.extractionOf).not.toHaveBeenCalled();
  });
});

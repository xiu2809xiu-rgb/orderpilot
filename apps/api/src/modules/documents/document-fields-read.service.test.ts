import { describe, expect, it, vi } from "vitest";
import {
  ConflictError,
  DomainError,
  NotFoundError,
} from "../../common/domain-error.js";
import type { DocumentAuditor } from "./document-auditor.js";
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
  runNo: 1,
  mock: true,
  model: "mock-llm-1",
  promptVersion: "extract-po/1",
  lineCount: 1,
  warnings: ["lines_do_not_add_up"],
  createdAt: NOW,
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
          ...options.document,
        } as DocumentRecord);
  const repository = {
    findById: vi.fn(() => Promise.resolve(document)),
    extractionOf: vi.fn(() =>
      Promise.resolve(
        options.extraction === undefined ? extraction : options.extraction,
      ),
    ),
  };
  const auditor = { fieldsRefused: vi.fn(() => Promise.resolve()) };
  const service = new DocumentFieldsReadService(
    repository as unknown as DocumentRepository,
    auditor as unknown as DocumentAuditor,
  );
  return { service, repository, auditor };
}

describe("DocumentFieldsReadService.fields", () => {
  it("answers the reader, the lines, the warnings and the fields in the order stored", async () => {
    const t = setup();
    expect(await t.service.fields(actor(), ID, REQUEST)).toEqual({
      documentId: ID,
      reader: {
        mock: true,
        model: "mock-llm-1",
        promptVersion: "extract-po/1",
        readAt: NOW.toISOString(),
      },
      lines: 1,
      warnings: ["lines_do_not_add_up"],
      fields: extraction.fields,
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
  });

  it("answers 409 when no fields are stored", async () => {
    const t = setup({ extraction: null });
    await expect(t.service.fields(actor(), ID, REQUEST)).rejects.toBeInstanceOf(
      ConflictError,
    );
  });
});

import { describe, expect, it } from "vitest";
import type { AuditService } from "../../audit/audit.service.js";
import { DocumentAuditor } from "./document-auditor.js";
import type { DocumentActor, DocumentRecord } from "./document-types.js";

const NOW = new Date("2026-12-14T08:00:00.000Z");
const ID = "0198a3c2-4b1e-7c4a-9f10-2d3e4f5a6b7c";

const document = {
  id: ID,
  fileName: "a-private-name.pdf",
  runNo: 2,
  uploadedById: "u1",
  counts: { pages: 1, segments: 2, characters: 30, hidden: 0 },
} as unknown as DocumentRecord;
const actor: DocumentActor = {
  userId: "u2",
  role: "WAREHOUSE",
  displayName: "Wanda Warehouse",
  demo: true,
  sessionId: "s1",
};

function setup() {
  const rows: Record<string, unknown>[] = [];
  const audit = {
    record: (row: Record<string, unknown>) => {
      rows.push(row);
      return Promise.resolve();
    },
  } as unknown as AuditService;
  // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- an abstract DI token used as an interface: a cast to it is stripped by no-unnecessary-type-assertion
  const auditor = new DocumentAuditor(audit, {
    now: () => NOW,
  });
  return { auditor, rows };
}

describe("the audit rows of reading a document's fields", () => {
  it("writes document.fields-read as the document reader, with counts and the model, and no value or name", async () => {
    const { auditor, rows } = setup();
    await auditor.fieldsRead(document, "trace-1", {
      fields: 21,
      toCheck: 3,
      lines: 2,
      mock: true,
      model: "mock-llm-1",
      promptVersion: "extract-po/3",
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actor: { kind: "system", name: "document-reader" },
      action: "document.fields-read",
      entityType: "Document",
      entityId: ID,
      traceId: "trace-1",
      changes: {
        documentId: ID,
        runNo: 2,
        uploadedById: "u1",
        fields: 21,
        toCheck: 3,
        lines: 2,
        mock: true,
        model: "mock-llm-1",
        promptVersion: "extract-po/3",
      },
    });
    expect(JSON.stringify(rows)).not.toContain("a-private-name");
  });

  it("writes document.classified as the document reader, with codes and counts only (A-1)", async () => {
    const { auditor, rows } = setup();
    await auditor.classified(document, "trace-c", {
      type: "PACKING_LIST",
      certainty: "clear",
      confidence: 0.95,
      uncertain: false,
      reasons: ["found_where_pointed", "text_read_by_model"],
      evidence: "exact",
      fieldsNext: false,
      mock: true,
      model: "mock-llm-1",
      promptVersion: "classify-document/1",
    });
    expect(rows[0]).toMatchObject({
      actor: { kind: "system", name: "document-reader" },
      action: "document.classified",
      entityId: ID,
      traceId: "trace-c",
      changes: {
        documentId: ID,
        runNo: 2,
        uploadedById: "u1",
        type: "PACKING_LIST",
        certainty: "clear",
        confidence: 0.95,
        uncertain: false,
        reasons: "found_where_pointed,text_read_by_model",
        evidence: "exact",
        fieldsNext: false,
        mock: true,
        model: "mock-llm-1",
        promptVersion: "classify-document/1",
      },
    });
    expect(JSON.stringify(rows)).not.toContain("a-private-name");
  });

  it("writes document.ai-blocked with the code and no name", async () => {
    const { auditor, rows } = setup();
    await auditor.aiBlocked(document, "ai_not_allowed", "trace-2");
    expect(rows[0]).toMatchObject({
      actor: { kind: "system", name: "document-reader" },
      action: "document.ai-blocked",
      changes: { documentId: ID, reasonCode: "ai_not_allowed" },
    });
    expect(JSON.stringify(rows)).not.toContain("a-private-name");
  });

  it("writes document.fields-refused as the person who asked, naming the id asked for and never a name", async () => {
    const { auditor, rows } = setup();
    await auditor.fieldsRefused(actor, ID, { ip: "10.0.0.1", traceId: "t3" });
    expect(rows[0]).toMatchObject({
      actor: { kind: "user", userId: "u2", role: "WAREHOUSE" },
      action: "document.fields-refused",
      entityId: ID,
      changes: { reasonCode: "price_masked", outcome: "refused" },
      traceId: "t3",
    });
  });

  it("still writes the failed and not-read rows, now with the codes of the fields step", async () => {
    const { auditor, rows } = setup();
    await auditor.readFailed(document, "ai_bad_answer", "t4");
    await auditor.notRead(document, "too_many_lines", "t5");
    expect(
      rows.map((r) => (r.changes as { reasonCode: string }).reasonCode),
    ).toEqual(["ai_bad_answer", "too_many_lines"]);
  });
});

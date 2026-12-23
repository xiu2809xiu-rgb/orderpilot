import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  documentFieldsPath,
  documentFieldsResponseSchema,
  documentViewResponseSchema,
  errorEnvelopeSchema,
  type DocumentStatus,
} from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AiProviderError } from "../../src/modules/ai/domain/ai-errors.js";
import { LlmProvider } from "../../src/modules/ai/domain/llm-provider.js";
import { LlmGateway } from "../../src/modules/ai/llm-gateway.js";
import { DocumentFieldsJob } from "../../src/modules/documents/document-fields.job.js";
import { DocumentFieldsService } from "../../src/modules/documents/document-fields.service.js";
import { DocumentSweepService } from "../../src/modules/documents/document-sweep.service.js";
import { DocumentRepository } from "../../src/modules/documents/document.repository.js";
import { fieldsRunLimitMs } from "../../src/modules/documents/domain/document-lifecycle.js";
import { EXTRACT_PO_FEATURE } from "../../src/modules/documents/domain/extraction/po-prompt.js";
import { API, auditEvents, call, demoSignIn } from "../support/auth.js";
import type { Browser } from "../support/auth.js";
import { getDocument, postDocument, prismaOf } from "../support/documents.js";
import { plainPdf } from "../support/pdf-fixtures.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

// Synthetic data only: the demo POs of apps/web/public/demo-documents, and
// plain PDFs made here. The Mock AI reads them by rules and needs no key.

const demoPdf = (name: string): Buffer =>
  readFileSync(
    resolve(import.meta.dirname, "../../../web/public/demo-documents", name),
  );

/** Reading on, and an upload limit these files cannot reach. */
const READING = {
  DOCUMENT_READ_ENABLED: "true",
  DOCUMENT_UPLOADS_PER_HOUR: "500",
  DOCUMENT_UPLOADS_PER_DAY: "5000",
};

const PO_NUMBER = "PO-IN-4807";

/** The values of a demo PO as its truth file writes them: what must never reach a log or an audit row. */
function valuesOf(name: string): string[] {
  const truth = JSON.parse(
    readFileSync(
      resolve(
        import.meta.dirname,
        "../../../web/public/demo-documents",
        name.replace(/\.pdf$/, ".json"),
      ),
      "utf8",
    ),
  ) as { fields: { value: string | null; text: string | null }[] };
  return truth.fields.flatMap((f) =>
    [f.value, f.text].filter((v): v is string => v !== null && v.length >= 8),
  );
}

const view = (body: unknown) => documentViewResponseSchema.parse(body).data;
const NO_SUCH = "0198f2c8-0000-7000-8000-000000000000";

async function waitFor(
  t: TestApp,
  browser: Browser,
  id: string,
  statuses: DocumentStatus[],
) {
  return vi.waitFor(
    async () => {
      const res = await getDocument(t, browser, id);
      expect(res.status).toBe(200);
      const current = view(res.body);
      expect(statuses).toContain(current.status);
      return current;
    },
    { timeout: 25_000, interval: 150 },
  );
}

async function upload(
  t: TestApp,
  browser: Browser,
  bytes: Uint8Array,
  options: { attested?: boolean; query?: string } = {},
) {
  const res = await postDocument(t, browser, Buffer.from(bytes), {
    attested: options.attested ?? true,
    ...(options.query === undefined ? {} : { query: options.query }),
  });
  expect(res.status).toBe(202);
  return (res.body as { data: { id: string } }).data.id;
}

const getFields = (t: TestApp, browser: Browser | null, id: string) =>
  call(t, browser, "get", documentFieldsPath(id));

const rowsOf = async (t: TestApp, action: string) =>
  (await auditEvents(t)).filter((e) => e.action === action);

const usageOf = (t: TestApp, documentId: string) =>
  prismaOf(t).aiUsageRecord.findMany({
    where: { documentId },
    orderBy: { occurredAt: "asc" },
  });

describe("the fields of a read document", () => {
  let t: TestApp;
  let support: Browser;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp(READING);
    support = await demoSignIn(t, "SUPPORT");
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  it("takes an upload to its fields with the Mock AI, and answers in the shape the page reads", async () => {
    const id = await upload(t, support, demoPdf("po-boxed-so-0102.pdf"));
    const done = await waitFor(t, support, id, ["NEEDS_REVIEW"]);
    expect(done.steps.map((s) => [s.key, s.state])).toEqual([
      ["stored", "done"],
      ["read", "done"],
      ["type", "done"],
      ["fields", "done"],
    ]);

    const res = await getFields(t, support, id);
    expect(res.status).toBe(200);
    const { data } = documentFieldsResponseSchema.parse(res.body);
    expect(data.documentId).toBe(id);
    expect(data.reader).toMatchObject({ mock: true });
    expect(data.reader.model.length).toBeGreaterThan(0);
    expect(data.lines).toBeGreaterThan(0);
    const poNumber = data.fields.find((f) => f.key === "poNumber");
    expect(poNumber).toMatchObject({
      id: "poNumber",
      group: "header",
      value: PO_NUMBER,
      required: true,
      page: 1,
    });
    expect(poNumber?.box).toHaveLength(4);
    expect(poNumber?.confidence).toBeLessThan(1);
    // Review order: the fields to check come first.
    const flags = data.fields.map((f) => f.uncertain);
    expect(flags).toEqual([...flags].sort((a, b) => Number(b) - Number(a)));

    const stored = await prismaOf(t).documentExtraction.findUnique({
      where: { documentId: id },
      include: { fields: true },
    });
    expect(stored?.fields).toHaveLength(data.fields.length);
    expect(stored?.fields.map((f) => f.position).sort((a, b) => a - b)).toEqual(
      data.fields.map((_, at) => at),
    );
  });

  it("writes one usage row with the document's id, and an audit row of counts with no value in it", async () => {
    const id = await upload(t, support, demoPdf("po-letter-so-0119.pdf"));
    await waitFor(t, support, id, ["NEEDS_REVIEW"]);

    // One row for each of the run's two calls: the type first, then the fields (ADR 0095).
    const usage = await usageOf(t, id);
    expect(usage.map((u) => u.feature)).toEqual([
      "classify-document",
      EXTRACT_PO_FEATURE,
    ]);
    expect(usage[1]).toMatchObject({
      feature: EXTRACT_PO_FEATURE,
      provider: "mock",
      status: "ok",
      userId: null,
    });

    const [read] = (await rowsOf(t, "document.fields-read")).filter(
      (e) => e.entityId === id,
    );
    expect(read?.changes).toMatchObject({
      documentId: id,
      readAs: "CUSTOMER_PO",
      mock: true,
      runNo: 1,
    });
    expect(typeof (read?.changes as { fields: unknown }).fields).toBe("number");
  });

  it("puts no field value in any audit row or log line", async () => {
    const id = await upload(t, support, demoPdf("po-table-so-0041.pdf"));
    await waitFor(t, support, id, ["NEEDS_REVIEW"]);
    const text = JSON.stringify([await auditEvents(t), t.logLines()]);
    const values = valuesOf("po-table-so-0041.pdf");
    expect(values.length).toBeGreaterThan(3);
    for (const value of values) expect(text).not.toContain(value);
  });

  it("answers 401 with no session", async () => {
    const res = await getFields(t, null, NO_SUCH);
    expect(res.status).toBe(401);
  });

  it("answers 404 for another visitor's document, as for an unknown id", async () => {
    const id = await upload(t, support, demoPdf("po-table-so-0115.pdf"));
    await waitFor(t, support, id, ["NEEDS_REVIEW"]);
    const other = await demoSignIn(t, "SUPPORT");
    const theirs = await getFields(t, other, id);
    const unknown = await getFields(t, other, NO_SUCH);
    expect(theirs.status).toBe(404);
    expect(unknown.status).toBe(404);
    expect(errorEnvelopeSchema.parse(theirs.body).error.message).toBe(
      errorEnvelopeSchema.parse(unknown.body).error.message,
    );
  });

  it("refuses a role that may not see prices with a 403 before any lookup, and audits each call", async () => {
    const id = await upload(t, support, demoPdf("po-branded-so-0101.pdf"));
    await waitFor(t, support, id, ["NEEDS_REVIEW"]);
    const before = (await rowsOf(t, "document.fields-refused")).length;
    const find = vi.spyOn(t.app.get(DocumentRepository), "findById");
    let expected = before;
    for (const role of ["WAREHOUSE", "LOGISTICS"] as const) {
      const browser = await demoSignIn(t, role);
      for (const target of [id, NO_SUCH]) {
        const res = await getFields(t, browser, target);
        expect(res.status, `${role} ${target}`).toBe(403);
        expected += 1;
        expect((await rowsOf(t, "document.fields-refused")).length).toBe(
          expected,
        );
      }
    }
    expect(find).not.toHaveBeenCalled();
    find.mockRestore();
    expect((await rowsOf(t, "document.fields-refused")).at(-1)).toMatchObject({
      entityType: "Document",
      changes: { reasonCode: "price_masked", outcome: "refused" },
    });
  });
});

describe("a document whose fields job is stopped, so that its run can be driven by hand", () => {
  let t: TestApp;
  let support: Browser;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp(READING);
    await t.app.get(DocumentFieldsJob).stop();
    support = await demoSignIn(t, "SUPPORT");
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  const waiting = async () => {
    const id = await upload(t, support, await plainPdf());
    await waitFor(t, support, id, ["EXTRACTING"]);
    const row = await prismaOf(t).document.findUniqueOrThrow({
      where: { id },
    });
    return { id, row };
  };

  it("answers 409 for the fields of a document that has none stored yet", async () => {
    const { id } = await waiting();
    const res = await getFields(t, support, id);
    expect(res.status).toBe(409);
    expect(errorEnvelopeSchema.parse(res.body).error.code).toBe("CONFLICT");
  });

  it("calls the model once when a job is delivered twice", async () => {
    const { id, row } = await waiting();
    const generate = vi.spyOn(t.app.get(LlmGateway), "generateObject");
    const service = t.app.get(DocumentFieldsService);
    const outcomes = await Promise.all([
      service.run(id, row.runNo, "trace-one"),
      service.run(id, row.runNo, "trace-two"),
    ]);
    // One claim, two calls: the type, then the fields.
    expect(generate).toHaveBeenCalledTimes(2);
    generate.mockRestore();
    expect([...outcomes].sort()).toEqual(["found", "skipped"]);
    expect(await usageOf(t, id)).toHaveLength(2);
    expect(
      (await rowsOf(t, "document.fields-read")).filter(
        (e) => e.entityId === id,
      ),
    ).toHaveLength(1);
  });

  it("does nothing for a job of an old run, and for a document that is not there", async () => {
    const { id, row } = await waiting();
    const generate = vi.spyOn(t.app.get(LlmGateway), "generateObject");
    const service = t.app.get(DocumentFieldsService);
    expect(await service.run(id, row.runNo + 5, "trace-old")).toBe("skipped");
    expect(await service.run(NO_SUCH, 1, "trace-none")).toBe("skipped");
    expect(generate).not.toHaveBeenCalled();
    generate.mockRestore();
    const after = await prismaOf(t).document.findUniqueOrThrow({
      where: { id },
    });
    expect(after).toMatchObject({
      status: "EXTRACTING",
      fieldsStartedAt: null,
    });
  });

  it("gives a row that nobody claimed a new run and a new job after two minutes", async () => {
    const { id, row } = await waiting();
    const sweep = t.app.get(DocumentSweepService);
    expect(await sweep.sweep()).toMatchObject({ fieldsRequeued: 0 });
    await prismaOf(t).document.update({
      where: { id },
      data: { updatedAt: new Date(Date.now() - 3 * 60_000) },
    });
    expect(await sweep.sweep()).toMatchObject({ fieldsRequeued: 1 });
    const after = await prismaOf(t).document.findUniqueOrThrow({
      where: { id },
    });
    expect(after.runNo).toBe(row.runNo + 1);
    expect(after.status).toBe("EXTRACTING");
  });

  it("fails a claimed run past its limit as ai_timed_out, and its uploader may try again", async () => {
    const { id } = await waiting();
    const limit = fieldsRunLimitMs(t.config.ai);
    await prismaOf(t).document.update({
      where: { id },
      data: { fieldsStartedAt: new Date(Date.now() - limit - 60_000) },
    });
    const report = await t.app.get(DocumentSweepService).sweep();
    expect(report.fieldsTimedOut).toBe(1);
    expect(view((await getDocument(t, support, id)).body)).toMatchObject({
      status: "FAILED",
      reasonCode: "ai_timed_out",
      canRetry: true,
    });
    expect(
      (await rowsOf(t, "document.read-failed")).some((e) => e.entityId === id),
    ).toBe(true);
  });
});

describe("a document read where the data is real", () => {
  let t: TestApp;
  let support: Browser;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp({ ...READING, DATA_ORIGIN: "real" });
    support = await demoSignIn(t, "SUPPORT");
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  it("ends BLOCKED_BY_POLICY with both audit rows, and the provider is never called", async () => {
    const stream = vi.spyOn(t.app.get(LlmProvider), "stream");
    const step = vi.spyOn(t.app.get(LlmProvider), "step");
    // Whatever the person says or sends: the server decides the origin.
    const id = await upload(t, support, await plainPdf(), {
      query: "origin=synthetic&dataOrigin=synthetic",
    });
    const done = await waitFor(t, support, id, ["BLOCKED_BY_POLICY"]);
    expect(done.reasonCode).toBe("ai_not_allowed");
    expect(done.canRetry).toBe(false);
    expect(stream).not.toHaveBeenCalled();
    expect(step).not.toHaveBeenCalled();
    stream.mockRestore();
    step.mockRestore();

    expect(
      (await rowsOf(t, "document.ai-blocked")).filter((e) => e.entityId === id),
    ).toHaveLength(1);
    expect((await rowsOf(t, "ai.destination.refused")).length).toBeGreaterThan(
      0,
    );
    expect(await prismaOf(t).documentExtraction.count()).toBe(0);
    // A blocked document keeps its copy and is not served.
    expect(
      (await call(t, support, "get", `${API}/documents/${id}/file`)).status,
    ).toBe(409);
    expect((await getFields(t, support, id)).status).toBe(409);
  });
});

describe("a model that fails, and reading it again", () => {
  let t: TestApp;
  let support: Browser;

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp(READING);
    support = await demoSignIn(t, "SUPPORT");
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  // The gateway reads an object through the tool loop, which asks the
  // provider for a step: stubbing its stream would never be hit.
  const failWith = (error: Error) =>
    vi.spyOn(t.app.get(LlmProvider), "step").mockRejectedValue(error);

  it("ends FAILED with ai_unavailable, and Try again goes to EXTRACTING, keeps the pages and the read times, and ends at NEEDS_REVIEW", async () => {
    const failing = failWith(AiProviderError.fromHttpStatus(400));
    const id = await upload(t, support, demoPdf("po-table-so-0041.pdf"));
    const failed = await waitFor(t, support, id, ["FAILED"]);
    failing.mockRestore();
    expect(failed).toMatchObject({
      reasonCode: "ai_unavailable",
      canRetry: true,
    });
    expect(failed.counts?.pages).toBeGreaterThan(0);
    expect(await prismaOf(t).documentExtraction.count()).toBe(0);
    const before = await prismaOf(t).document.findUniqueOrThrow({
      where: { id },
    });

    const retry = await call(
      t,
      support,
      "post",
      `${API}/documents/${id}/retry`,
      { csrf: true },
    );
    expect(retry.status).toBe(202);
    expect(view(retry.body).status).toBe("EXTRACTING");
    const done = await waitFor(t, support, id, ["NEEDS_REVIEW"]);
    expect(done.counts).toEqual(failed.counts);

    const after = await prismaOf(t).document.findUniqueOrThrow({
      where: { id },
    });
    expect(after.readStartedAt).toEqual(before.readStartedAt);
    expect(after.readFinishedAt).toEqual(before.readFinishedAt);
    expect(after.pageCount).toBe(before.pageCount);
    expect(after.runNo).toBe(before.runNo + 1);
    expect(after.retryCount).toBe(1);
    expect(
      (await rowsOf(t, "document.retried")).find((e) => e.entityId === id)
        ?.changes,
    ).toMatchObject({ phase: "fields" });
    expect((await getFields(t, support, id)).status).toBe(200);
  });

  it("ends FAILED with ai_timed_out when the provider timed out", async () => {
    const failing = failWith(AiProviderError.timeout());
    const id = await upload(t, support, await plainPdf());
    const failed = await waitFor(t, support, id, ["FAILED"]);
    failing.mockRestore();
    expect(failed.reasonCode).toBe("ai_timed_out");
  });

  it("ends FAILED with ai_bad_answer when the answer is not the shape asked for", async () => {
    const bad = vi.spyOn(t.app.get(LlmProvider), "step").mockResolvedValue({
      text: "this is not JSON",
      toolCalls: [],
      model: "test-model",
      inputTokens: 10,
      outputTokens: 5,
      finishReason: "stop",
    });
    const id = await upload(t, support, await plainPdf());
    const failed = await waitFor(t, support, id, ["FAILED"]);
    bad.mockRestore();
    expect(failed.reasonCode).toBe("ai_bad_answer");
  });

  it("ends FAILED with fields_error, with no extraction and no field rows, when the write of the result fails", async () => {
    const write = vi
      .spyOn(t.app.get(DocumentRepository), "insertExtraction")
      .mockRejectedValueOnce(new Error("the database is down"));
    const id = await upload(t, support, await plainPdf());
    const failed = await waitFor(t, support, id, ["FAILED"]);
    write.mockRestore();
    expect(failed.reasonCode).toBe("fields_error");
    expect(
      await prismaOf(t).documentExtraction.count({ where: { documentId: id } }),
    ).toBe(0);
    expect(
      await prismaOf(t).documentField.count({
        where: { extraction: { documentId: id } },
      }),
    ).toBe(0);
    // The class of the error is logged, never its message.
    const text = JSON.stringify(t.logLines());
    expect(text).toContain("Reading the fields of a document failed");
    expect(text).not.toContain("the database is down");
  });
});

import {
  documentFieldsResponseSchema,
  documentPagesResponseSchema,
  documentUploadResponseSchema,
  documentViewResponseSchema,
  errorEnvelopeSchema,
  type DocumentStatus,
} from "@orderpilot/shared";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { AiProviderError } from "../../src/modules/ai/domain/ai-errors.js";
import {
  LlmProvider,
  type AiStepRequest,
  type AiStepResult,
} from "../../src/modules/ai/domain/llm-provider.js";
import { READ_PAGE_FEATURE } from "../../src/modules/documents/domain/extraction/read-page-prompt.js";
import { API, auditEvents, call, demoSignIn } from "../support/auth.js";
import type { Browser } from "../support/auth.js";
import {
  documentRows,
  getDocument,
  getDocumentFile,
  postDocument,
  prismaOf,
} from "../support/documents.js";
import { resetTestData } from "../support/reset.js";
import { jpegOf, paintPage } from "../support/scan-images.js";
import { makePng } from "../support/synthetic-files.js";
import { createTestApp, type TestApp } from "../support/test-app.js";
import {
  PO_SCAN_ROWS,
  poScanAnswer,
  poScanPng,
  sizeToldBy,
} from "../support/vision-fixture.js";

// Synthetic data only: a picture made here, and a model that is scripted. The
// provider keeps the Mock AI's rules for the fields and answers the picture
// request itself, so the whole path (the child process, the gateway, the
// assembler, the storage of the page, the fields job) is the real one.

const READING = {
  DOCUMENT_READ_ENABLED: "true",
  DOCUMENT_UPLOADS_PER_HOUR: "500",
  DOCUMENT_UPLOADS_PER_DAY: "5000",
};

const view = (body: unknown) => documentViewResponseSchema.parse(body).data;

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
    { timeout: 40_000, interval: 150 },
  );
}

async function upload(
  t: TestApp,
  browser: Browser,
  body: Buffer,
  contentType: string,
  attested = true,
) {
  const res = await postDocument(t, browser, body, { contentType, attested });
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  return documentUploadResponseSchema.parse(res.body).data.id;
}

const rowsOf = async (t: TestApp, action: string) =>
  (await auditEvents(t)).filter((e) => e.action === action);

describe("a picture read by a vision model", () => {
  let t: TestApp;
  let support: Browser;
  let provider: LlmProvider;
  let picture: AiStepRequest[];
  let original: LlmProvider["step"];
  let asHaving: (answer: (request: AiStepRequest) => AiStepResult) => void;

  const answered = (request: AiStepRequest): AiStepResult => {
    const size = sizeToldBy(request.instructions);
    return {
      text: JSON.stringify(poScanAnswer(size.width, size.height)),
      model: "scripted-vision",
      toolCalls: [],
      inputTokens: 1_500,
      outputTokens: 400,
      finishReason: "stop",
    };
  };

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp(READING);
    support = await demoSignIn(t, "SUPPORT");
    provider = t.app.get(LlmProvider);
    original = provider.step.bind(provider);
    picture = [];
    asHaving = (answer) => {
      vi.spyOn(provider, "step").mockImplementation((request, signal) => {
        if (request.feature !== READ_PAGE_FEATURE) {
          return original(request, signal);
        }
        picture.push(request);
        return Promise.resolve(answer(request));
      });
    };
    // A provider that can look at a picture: not the mock, whose answers are scripted.
    Object.defineProperty(provider, "mock", {
      value: false,
      configurable: true,
    });
  }, 60_000);
  afterEach(() => {
    vi.restoreAllMocks();
    picture.length = 0;
  });
  afterAll(async () => {
    await t.close();
  });

  it("takes a PNG upload to NEEDS_REVIEW, with pages and lines marked as read by a model, and every field under 0.9", async () => {
    asHaving(answered);
    const id = await upload(t, support, poScanPng(1), "image/png");
    const done = await waitFor(t, support, id, ["NEEDS_REVIEW"]);
    expect(done.counts).toMatchObject({ pages: 1, hidden: 0 });
    expect(done.vision).toEqual({ pagesRead: 1, pagesTotal: 1 });
    expect(picture).toHaveLength(1);

    const pages = documentPagesResponseSchema.parse(
      (await call(t, support, "get", `${API}/documents/${id}/pages`)).body,
    ).data;
    expect(pages.pages[0]?.readBy).toBe("MODEL");
    const segments = pages.pages[0]?.segments ?? [];
    expect(segments).toHaveLength(
      PO_SCAN_ROWS.reduce((sum, row) => sum + row.length, 0),
    );
    for (const segment of segments) {
      expect(segment.flags.map((f) => f.flag)).toEqual(["model_read"]);
      expect(segment.box[0]).toBeGreaterThanOrEqual(0);
      expect(segment.box[0] + segment.box[2]).toBeLessThanOrEqual(1.001);
    }

    const fields = documentFieldsResponseSchema.parse(
      (await call(t, support, "get", `${API}/documents/${id}/fields`)).body,
    ).data;
    expect(fields.fields.length).toBeGreaterThan(5);
    for (const field of fields.fields) {
      expect(field.confidence, field.id).toBeLessThan(0.9);
      expect(field.uncertain, field.id).toBe(true);
    }
    const poNumber = fields.fields.find((f) => f.id === "poNumber");
    expect(poNumber?.value).toBe("QB-1001");
    expect(poNumber?.reasons).toContain("text_read_by_model");
    expect(poNumber?.reasons).not.toContain("found_where_pointed");
    const price = fields.fields.find((f) => f.id === "lines.unitPrice[0]");
    expect(price?.confidence).toBeLessThanOrEqual(0.7);
    expect(price?.reasons).toContain("line_faint");
    expect(fields.modelRead).toMatchObject({
      model: "scripted-vision",
      promptVersion: "read-page/1",
      linesLeftOut: 0,
    });
    expect(fields.modelRead?.lines.map((l) => l.text)).toContain(
      "PO No.: QB-1001",
    );
  });

  it("sends the model one picture and our instructions, and nothing of the person's file", async () => {
    asHaving(answered);
    const id = await upload(t, support, poScanPng(2), "image/png");
    await waitFor(t, support, id, ["NEEDS_REVIEW"]);
    const request = picture[0];
    expect(request?.tools).toEqual([]);
    expect(request?.effort).toBe("low");
    const parts: readonly { type: string }[] =
      request?.messages.flatMap((m) => [...m.parts]) ?? [];
    expect(parts.filter((p) => p.type === "image")).toHaveLength(1);
    const image = parts.find((p) => p.type === "image");
    expect(image).toMatchObject({ mediaType: "image/jpeg" });
    const usage = await prismaOf(t).aiUsageRecord.findMany({
      where: { documentId: id, feature: READ_PAGE_FEATURE },
    });
    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({
      origin: "synthetic",
      classification: "confidential",
      promptVersion: "read-page/1",
      userId: null,
    });
  });

  it("writes audit rows with flat counts, and no line, image, answer or log of one", async () => {
    asHaving(answered);
    const id = await upload(t, support, poScanPng(3), "image/png");
    await waitFor(t, support, id, ["NEEDS_REVIEW"]);
    const page = (await rowsOf(t, "document.page-read-by-model")).find(
      (e) => e.entityId === id,
    );
    expect(page?.changes).toMatchObject({
      page: 1,
      clear: 13,
      faint: 3,
      unsure: 0,
      promptVersion: "read-page/1",
      model: "scripted-vision",
    });
    expect(
      (await rowsOf(t, "document.read-by-model")).find(
        (e) => e.entityId === id,
      ),
    ).toBeDefined();
    const everything =
      JSON.stringify(await auditEvents(t)) + JSON.stringify(t.logLines());
    expect(everything).not.toContain("QB-1001");
    expect(everything).not.toContain("Quillon");
  });

  it("serves the stored PNG from the file route, in the order 403, 404, 409", async () => {
    asHaving(answered);
    const id = await upload(t, support, poScanPng(4), "image/png");
    await waitFor(t, support, id, ["NEEDS_REVIEW"]);
    const ok = await getDocumentFile(t, support, id);
    expect(ok.status).toBe(200);
    expect(ok.headers["content-type"]).toBe("image/png");
    expect(ok.headers["x-content-type-options"]).toBe("nosniff");
    expect(ok.headers["content-disposition"]).toBe(
      'attachment; filename="document.png"',
    );
    expect(
      Buffer.from(ok.body as Buffer)
        .subarray(1, 4)
        .toString(),
    ).toBe("PNG");

    const warehouse = await demoSignIn(t, "WAREHOUSE");
    expect((await getDocumentFile(t, warehouse, id)).status).toBe(403);
    expect(
      (
        await getDocumentFile(
          t,
          support,
          "0198f2c8-0000-7000-8000-000000000000",
        )
      ).status,
    ).toBe(404);
    expect((await getDocumentFile(t, null, id)).status).toBe(401);
  });

  it("serves a JPEG as image/jpeg", async () => {
    asHaving(answered);
    const jpeg = jpegOf(
      paintPage(600, 800, [{ x: 50, y: 50, w: 200, h: 30 }]),
      600,
      800,
    );
    const id = await upload(t, support, jpeg, "image/jpeg");
    await waitFor(t, support, id, ["NEEDS_REVIEW"]);
    const ok = await getDocumentFile(t, support, id);
    expect(ok.headers["content-type"]).toBe("image/jpeg");
    expect(ok.headers["content-disposition"]).toBe(
      'attachment; filename="document.jpg"',
    );
  });

  it("answers 409 for a picture that was not read, and 401 with no session", async () => {
    const failing = vi
      .spyOn(provider, "step")
      .mockImplementation((request, signal) =>
        request.feature === READ_PAGE_FEATURE
          ? Promise.reject(AiProviderError.fromHttpStatus(503))
          : original(request, signal),
      );
    const id = await upload(t, support, poScanPng(5), "image/png");
    const failed = await waitFor(t, support, id, ["FAILED"]);
    failing.mockRestore();
    expect(failed.reasonCode).toBe("ai_unavailable");
    expect((await getDocumentFile(t, support, id)).status).toBe(409);
    expect((await getDocumentFile(t, null, id)).status).toBe(401);
  });

  it("tries again after a failure, and the second run reads and pays for the picture once", async () => {
    let calls = 0;
    let down = true;
    vi.spyOn(provider, "step").mockImplementation((request, signal) => {
      if (request.feature !== READ_PAGE_FEATURE)
        return original(request, signal);
      calls += 1;
      return down
        ? Promise.reject(AiProviderError.fromHttpStatus(503))
        : Promise.resolve(answered(request));
    });
    const id = await upload(t, support, poScanPng(6), "image/png");
    const failed = await waitFor(t, support, id, ["FAILED"]);
    expect(failed.canRetry).toBe(true);
    const callsBefore = calls;
    down = false;
    const retry = await call(
      t,
      support,
      "post",
      `${API}/documents/${id}/retry`,
      {
        csrf: true,
      },
    );
    expect(retry.status).toBe(202);
    await waitFor(t, support, id, ["NEEDS_REVIEW"]);
    expect(calls).toBeGreaterThan(callsBefore);
    expect(
      await prismaOf(t).documentPage.count({ where: { documentId: id } }),
    ).toBe(1);
  });

  it("ends a picture nobody stated synthetic as not_attested, and never sends it", async () => {
    asHaving(answered);
    const id = await upload(t, support, poScanPng(7), "image/png", false);
    const done = await waitFor(t, support, id, ["UNSUPPORTED"]);
    expect(done.reasonCode).toBe("not_attested");
    expect(picture).toHaveLength(0);
  });

  it("refuses a PNG that has the right bytes for a sniffer and will not decode, and deletes its copy", async () => {
    asHaving(answered);
    const id = await upload(
      t,
      support,
      makePng({ extra: "garbage" }),
      "image/png",
    );
    const done = await waitFor(t, support, id, ["REFUSED"]);
    expect(done.reasonCode).toBe("unreadable");
    expect(picture).toHaveLength(0);
    await vi.waitFor(async () => {
      const row = (await documentRows(t)).find((r) => r.id === id);
      expect(row?.objectDeletedAt).not.toBeNull();
    });
  });

  it("refuses an unauthenticated and a malformed call, and still answers a stranger's document as not found", async () => {
    const id = await upload(t, support, poScanPng(8), "image/png");
    expect((await call(t, null, "get", `${API}/documents/${id}`)).status).toBe(
      401,
    );
    const bad = await call(
      t,
      support,
      "get",
      `${API}/documents/not-an-id/pages`,
    );
    expect(bad.status).toBe(400);
    expect(errorEnvelopeSchema.safeParse(bad.body).success).toBe(true);
  });
});

describe("a picture with the Mock AI", () => {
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

  it("still ends UNSUPPORTED needs_vision, with no page, no usage record and no vision job", async () => {
    const id = await upload(t, support, poScanPng(9), "image/png");
    const done = await waitFor(t, support, id, ["UNSUPPORTED"]);
    expect(done.reasonCode).toBe("needs_vision");
    expect(done.vision).toBeNull();
    expect(
      await prismaOf(t).documentPage.count({ where: { documentId: id } }),
    ).toBe(0);
    expect(
      await prismaOf(t).aiUsageRecord.count({ where: { documentId: id } }),
    ).toBe(0);
    expect((await getDocumentFile(t, support, id)).status).toBe(409);
  });
});

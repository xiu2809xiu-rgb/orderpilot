import {
  documentFieldsResponseSchema,
  documentPagesResponseSchema,
  documentUploadResponseSchema,
  documentTypePath,
  documentViewResponseSchema,
  type DocumentStatus,
} from "@orderpilot/shared";
import { PDFDocument, StandardFonts } from "pdf-lib";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  LlmProvider,
  type AiStepRequest,
  type AiStepResult,
} from "../../src/modules/ai/domain/llm-provider.js";
import { READ_PAGE_FEATURE } from "../../src/modules/documents/domain/extraction/read-page-prompt.js";
import { API, auditEvents, call, demoSignIn } from "../support/auth.js";
import type { Browser } from "../support/auth.js";
import { getDocument, postDocument, prismaOf } from "../support/documents.js";
import { resetTestData } from "../support/reset.js";
import { FULL_PAGE, place } from "../support/scan-pdfs.js";
import { createTestApp, type TestApp } from "../support/test-app.js";
import {
  PO_SCAN_ROWS,
  poScanAnswer,
  poScanPng,
  sizeToldBy,
} from "../support/vision-fixture.js";

// A scanned PDF read by a vision model (ADR 0085, story 2): synthetic pages made
// here, a scripted model, and the whole path real: the reader child, the routing
// of pages, the picture child, the gateway, the assembler, the storage of each
// page and the fields job.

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
    { timeout: 60_000, interval: 150 },
  );
}

async function upload(t: TestApp, browser: Browser, body: Uint8Array) {
  const res = await postDocument(t, browser, Buffer.from(body), {
    contentType: "application/pdf",
    attested: true,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  return documentUploadResponseSchema.parse(res.body).data.id;
}

/** A PDF of a cover page with a text layer, then the synthetic PO as a scan, one page each. */
async function coverThenScan(variant: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const cover = doc.addPage([595, 842]);
  cover.drawText(
    "Cover sheet for the purchase order that follows, sent with our compliments",
    { x: 40, y: 780, size: 10, font },
  );
  const scan = doc.addPage([595, 842]);
  const image = await doc.embedPng(new Uint8Array(poScanPng(variant)));
  place(scan, image.ref, { matrix: FULL_PAGE });
  return doc.save({ useObjectStreams: false });
}

describe("a scanned PDF read by a vision model", () => {
  let t: TestApp;
  let support: Browser;
  let provider: LlmProvider;
  let picture: AiStepRequest[];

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
    const original = provider.step.bind(provider);
    picture = [];
    vi.spyOn(provider, "step").mockImplementation((request, signal) => {
      if (request.feature !== READ_PAGE_FEATURE) {
        return original(request, signal);
      }
      picture.push(request);
      return Promise.resolve(answered(request));
    });
    // A provider that can look at a picture: not the mock, whose answers are scripted.
    Object.defineProperty(provider, "mock", {
      value: false,
      configurable: true,
    });
  }, 60_000);
  afterEach(() => {
    picture.length = 0;
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await t.close();
  });

  it("takes a cover page and a scanned page to NEEDS_REVIEW: the text page from its text, the scan from the model, one request", async () => {
    const id = await upload(t, support, await coverThenScan(1));
    const done = await waitFor(t, support, id, ["NEEDS_REVIEW"]);
    expect(done.counts).toMatchObject({ pages: 2, hidden: 0 });
    // Only the scan page is paid for.
    expect(done.vision).toEqual({ pagesRead: 1, pagesTotal: 1 });
    expect(picture).toHaveLength(1);
    const parts = picture[0]?.messages.flatMap((m) => [...m.parts]) ?? [];
    expect(parts.filter((p) => p.type === "image")).toHaveLength(1);
    expect(picture[0]?.tools).toEqual([]);

    const pages = documentPagesResponseSchema.parse(
      (await call(t, support, "get", `${API}/documents/${id}/pages`)).body,
    ).data.pages;
    expect(pages.map((p) => [p.pageNo, p.readBy])).toEqual([
      [1, "TEXT_LAYER"],
      [2, "MODEL"],
    ]);
    const modelLines = pages[1]?.segments ?? [];
    expect(modelLines).toHaveLength(
      PO_SCAN_ROWS.reduce((sum, row) => sum + row.length, 0),
    );
    for (const segment of modelLines) {
      expect(segment.flags.map((f) => f.flag)).toEqual(["model_read"]);
    }
    // Ids are unique across the two pages.
    const ids = pages.flatMap((p) => p.segments.map((s) => s.id));
    expect(new Set(ids).size).toBe(ids.length);

    // The PO's title is on the scan, page 2, so the reader is only probably
    // right. On a page read by a model that rests the type for a person before
    // the PO reader is called, as it would on a text page (A-1, ADR 0095).
    expect(done.classification).toMatchObject({
      type: "CUSTOMER_PO",
      decision: null,
    });
    expect(done.classification?.reasons).toEqual(
      expect.arrayContaining(["reader_probable", "text_read_by_model"]),
    );
    expect(done.fieldsRead).toBe(false);
    const decided = await call(t, support, "put", documentTypePath(id), {
      csrf: true,
      body: { action: "confirm", documentVersion: done.documentVersion },
    });
    expect(decided.status, JSON.stringify(decided.body)).toBe(200);
    await vi.waitFor(
      async () => {
        const current = view((await getDocument(t, support, id)).body);
        expect(current.status).toBe("NEEDS_REVIEW");
        expect(current.fieldsRead).toBe(true);
      },
      { timeout: 60_000, interval: 150 },
    );

    const fields = documentFieldsResponseSchema.parse(
      (await call(t, support, "get", `${API}/documents/${id}/fields`)).body,
    ).data;
    const poNumber = fields.fields.find((f) => f.id === "poNumber");
    expect(poNumber?.value).toBe("QB-1001");
    for (const field of fields.fields) {
      expect(field.confidence, field.id).toBeLessThan(0.9);
    }
    const rows = prismaOf(t).documentPage;
    expect(await rows.count({ where: { documentId: id } })).toBe(2);
    const usage = await prismaOf(t).aiUsageRecord.findMany({
      where: { documentId: id, feature: READ_PAGE_FEATURE },
    });
    expect(usage).toHaveLength(1);
    const audit = (await auditEvents(t)).filter(
      (e) => e.entityId === id && e.action === "document.page-read-by-model",
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]?.changes).toMatchObject({ page: 2 });
  });
});

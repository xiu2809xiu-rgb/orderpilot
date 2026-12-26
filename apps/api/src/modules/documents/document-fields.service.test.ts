import { DOCUMENT_TYPES_READ_NOW } from "@orderpilot/shared";
import { describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../../config/app-config.js";
import type { Database } from "../../database/database.js";
import {
  ScriptedProvider,
  answer,
  harness,
} from "../../../test/support/gateway-harness.js";
import {
  rulePages,
  type RuleRowSpec,
} from "../../../test/support/rule-pages.js";
import { AiProviderError } from "../ai/domain/ai-errors.js";
import { classifyMockScript } from "./classify-mock-script.js";
import type { DocumentAuditor } from "./document-auditor.js";
import { DocumentFieldsReader } from "./document-fields-reader.js";
import type { DocumentFilingService } from "./document-filing.service.js";
import { DocumentFieldsService } from "./document-fields.service.js";
import { DocumentTypeReader } from "./document-type-reader.js";
import type {
  DocumentRecord,
  NewClassification,
  StoredClassification,
} from "./document-types.js";
import type {
  DocumentRepository,
  FieldsEnd,
  NewExtraction,
} from "./document.repository.js";
import type { IndexedPage } from "./domain/text-layer.js";
import { CLASSIFY_DOCUMENT_FEATURE } from "./domain/extraction/classify-prompt.js";
import { EXTRACT_INVOICE_FEATURE } from "./domain/extraction/invoice-prompt.js";
import { EXTRACT_PACKING_LIST_FEATURE } from "./domain/extraction/packing-list-prompt.js";
import { EXTRACT_PI_FEATURE } from "./domain/extraction/pi-prompt.js";
import { EXTRACT_PO_FEATURE } from "./domain/extraction/po-prompt.js";
import {
  invoiceRuleMockScript,
  packingListRuleMockScript,
  piRuleMockScript,
} from "./field-rule-mock-scripts.js";
import { poRuleMockScript } from "./po-rule-mock-script.js";
import { FixedDocumentClock } from "../../../test/support/clock.js";

const ID = "0198a3c2-4b1e-7c4a-9f10-2d3e4f5a6b7c";
const NOW = new Date("2026-12-14T08:00:00.000Z");

const ROWS: RuleRowSpec[] = [
  [[8, "PURCHASE ORDER"]],
  [[8, "Quillon Bay Traders Ltd"]],
  [
    [8, "PO No.: QB-1001"],
    [60, "Currency: USD"],
  ],
  [[8, "PO date: 2026-11-30"]],
  [
    [6, "Part number"],
    [30, "Description"],
    [62, "Qty"],
    [72, "Unit price"],
    [86, "Amount"],
  ],
  [
    [6, "QB-A"],
    [30, "A thing"],
    [62, "2"],
    [72, "5.00"],
    [86, "10.00"],
  ],
  [
    [70, "Total"],
    [86, "10.00"],
  ],
];

const record = (over: Partial<DocumentRecord> = {}): DocumentRecord => ({
  id: ID,
  fileName: "a-private-name.pdf",
  byteSize: 1000,
  sha256: "a".repeat(64),
  objectKey: "documents/2026/12/x.pdf",
  status: "EXTRACTING",
  attested: true,
  attestedById: "u1",
  uploadedById: "u1",
  sessionFamilyId: null,
  dedupeScope: "user:u1",
  createdAt: NOW,
  version: 1,
  visionQueuedAt: null,
  visionStartedAt: null,
  visionFinishedAt: null,
  visionPages: null,
  visionPagesRead: 0,
  reasonCode: null,
  traceId: null,
  runNo: 1,
  retryCount: 0,
  readStartedAt: NOW,
  readFinishedAt: NOW,
  fieldsStartedAt: NOW,
  fieldsFinishedAt: null,
  counts: { pages: 1, segments: 10, characters: 100, hidden: 0 },
  objectDeletedAt: null,
  updatedAt: NOW,
  confirmedAt: null,
  confirmedById: null,
  orderNo: null,
  deletedAt: null,
  deletedById: null,
  deleteReasonCode: null,
  classification: null,
  readAs: null,
  ...over,
});

/** What a model that read a PO's title answers: the title is the first piece, s1. */
const PO_TYPE_ANSWER = JSON.stringify({
  type: "CUSTOMER_PO",
  title: { found: true, text: "PURCHASE ORDER", at: ["s1"] },
  certainty: "clear",
});

const typeAnswerOf = (
  type: string,
  title: { found: boolean; text: string; at: string[] },
  certainty = "clear",
) => answer(JSON.stringify({ type, title, certainty }));

/** A type stored by an earlier run, as the repository reads it back. */
const storedType = (
  over: Partial<StoredClassification> = {},
): StoredClassification => ({
  runNo: 1,
  mock: true,
  model: "mock",
  promptVersion: "classify-document/1",
  type: "CUSTOMER_PO",
  certainty: "clear",
  confidence: 0.95,
  reasons: [],
  unknownReasons: false,
  evidence: "exact",
  segmentIds: ["s1"],
  page: 1,
  box: null,
  createdAt: NOW,
  decidedType: null,
  decidedById: null,
  decidedAt: null,
  ...over,
});

interface Setup {
  readonly document?: DocumentRecord | null;
  readonly claim?: DocumentRecord | null;
  readonly pages?: IndexedPage[];
  readonly endFields?: (end: FieldsEnd) => boolean;
  readonly insertThrows?: boolean;
  readonly origin?: "synthetic" | "real";
  readonly harness?: Parameters<typeof harness>[0];
  /** What the row's lock answers inside the type transaction; the claimed row when left out. */
  readonly locked?: DocumentRecord | null;
}

function setup(options: Setup = {}) {
  const h = harness({ limits: { maxOutputTokens: 8_192 }, ...options.harness });
  h.scripts.register(EXTRACT_PO_FEATURE, poRuleMockScript);
  h.scripts.register(CLASSIFY_DOCUMENT_FEATURE, classifyMockScript);
  h.scripts.register(EXTRACT_PACKING_LIST_FEATURE, packingListRuleMockScript);
  h.scripts.register(EXTRACT_PI_FEATURE, piRuleMockScript);
  h.scripts.register(EXTRACT_INVOICE_FEATURE, invoiceRuleMockScript);
  const ends: FieldsEnd[] = [];
  const classifications: NewClassification[] = [];
  const extractions: NewExtraction[] = [];
  const audits: { name: string; args: unknown[] }[] = [];
  const current = options.document === undefined ? record() : options.document;
  const repository = {
    findById: vi.fn(() => Promise.resolve(current)),
    claimFields: vi.fn(() =>
      Promise.resolve(options.claim === undefined ? current : options.claim),
    ),
    pagesOf: vi.fn(() => Promise.resolve(options.pages ?? rulePages(ROWS))),
    endFields: vi.fn((_id: string, _run: number, end: FieldsEnd) => {
      ends.push(end);
      return Promise.resolve(options.endFields?.(end) ?? true);
    }),
    lock: vi.fn(() =>
      Promise.resolve(
        options.locked === undefined
          ? (options.claim ?? current)
          : options.locked,
      ),
    ),
    insertClassification: vi.fn((_id: string, value: NewClassification) => {
      classifications.push(value);
      return Promise.resolve();
    }),
    insertExtraction: vi.fn((_id: string, extraction: NewExtraction) => {
      if (options.insertThrows) return Promise.reject(new Error("disk full"));
      extractions.push(extraction);
      return Promise.resolve();
    }),
  };
  const auditor = {
    classified: vi.fn((...args: unknown[]) => {
      audits.push({ name: "classified", args });
      return Promise.resolve();
    }),
    fieldsRead: vi.fn((...args: unknown[]) => {
      audits.push({ name: "fields-read", args });
      return Promise.resolve();
    }),
    aiBlocked: vi.fn((...args: unknown[]) => {
      audits.push({ name: "ai-blocked", args });
      return Promise.resolve();
    }),
    readFailed: vi.fn((...args: unknown[]) => {
      audits.push({ name: "read-failed", args });
      return Promise.resolve();
    }),
    notRead: vi.fn((...args: unknown[]) => {
      audits.push({ name: "not-read", args });
      return Promise.resolve();
    }),
  };
  const config = {
    dataOrigin: options.origin ?? "synthetic",
  } as unknown as AppConfig;
  const service = new DocumentFieldsService(
    repository as unknown as DocumentRepository,
    auditor as unknown as DocumentAuditor,
    new FixedDocumentClock(NOW),
    {
      transaction: (work: () => Promise<unknown>) => work(),
    } as unknown as Database,
    new DocumentTypeReader(h.gateway, config),
    new DocumentFieldsReader(h.gateway, config),
    { refresh: () => Promise.resolve() } as unknown as DocumentFilingService,
  );
  return {
    service,
    h,
    repository,
    auditor,
    ends,
    extractions,
    audits,
    classifications,
  };
}

describe("DocumentFieldsService.run", () => {
  it("reads the fields through the gateway with the Mock AI, and stores them in one move with its audit row", async () => {
    const t = setup();
    expect(await t.service.run(ID, 1, "trace-1")).toBe("found");
    expect(t.ends).toEqual([
      {
        status: "NEEDS_REVIEW",
        reasonCode: null,
        traceId: "trace-1",
        now: NOW,
      },
    ]);
    expect(t.extractions).toHaveLength(1);
    const [extraction] = t.extractions;
    expect(extraction?.mock).toBe(true);
    expect(extraction?.promptVersion).toBe("extract-po/3");
    expect(extraction?.readAs).toBe("CUSTOMER_PO");
    expect(extraction?.lineCount).toBe(1);
    expect(extraction?.fields.find((f) => f.id === "poNumber")?.value).toBe(
      "QB-1001",
    );
    expect(t.audits.map((a) => a.name)).toEqual(["classified", "fields-read"]);
    const facts = t.audits[1]?.args[2] as Record<string, unknown>;
    expect(facts).toMatchObject({
      readAs: "CUSTOMER_PO",
      lines: 1,
      mock: true,
    });
    expect(typeof facts.fields).toBe("number");
    expect(typeof facts.toCheck).toBe("number");
    // The gateway wrote one usage row for each call, with the document's id and no actor.
    expect(t.h.rows.map((row) => row.context.feature)).toEqual([
      "classify-document",
      "extract-po",
    ]);
    expect(t.h.rows[1]?.context).toMatchObject({
      feature: "extract-po",
      classification: "confidential",
      origin: "synthetic",
      actor: null,
      documentId: ID,
      traceId: "trace-1",
    });
  });

  it("does nothing for a job of another run, and for a row that is no longer EXTRACTING", async () => {
    const other = setup();
    expect(await other.service.run(ID, 2, "t")).toBe("skipped");
    const moved = setup({ document: record({ status: "NEEDS_REVIEW" }) });
    expect(await moved.service.run(ID, 1, "t")).toBe("skipped");
    const missing = setup({ document: null });
    expect(await missing.service.run(ID, 1, "t")).toBe("skipped");
    for (const t of [other, moved, missing]) {
      expect(t.repository.claimFields).not.toHaveBeenCalled();
      expect(t.h.rows).toHaveLength(0);
    }
  });

  it("calls the model once for a job delivered twice: the second finds the claim taken", async () => {
    const t = setup();
    expect(await t.service.run(ID, 1, "t")).toBe("found");
    t.repository.claimFields.mockResolvedValueOnce(null);
    expect(await t.service.run(ID, 1, "t")).toBe("skipped");
    expect(t.h.rows).toHaveLength(2);
  });

  it("ends BLOCKED_BY_POLICY with ai_not_allowed, and writes the row that says so, when the file was not stated synthetic", async () => {
    const t = setup({
      document: record({ attested: false }),
      harness: {
        decision: { allowed: false, rule: "real-data", reason: "no" },
      },
    });
    expect(await t.service.run(ID, 1, "trace-b")).toBe("blocked");
    expect(t.ends).toEqual([
      {
        status: "BLOCKED_BY_POLICY",
        reasonCode: "ai_not_allowed",
        traceId: "trace-b",
        now: NOW,
      },
    ]);
    expect(t.audits.map((a) => a.name)).toEqual(["ai-blocked"]);
    expect(t.h.destinationRefusals[0]?.context.origin).toBe("real");
    expect(t.extractions).toEqual([]);
  });

  it.each([
    ["the deployment says real", "real", true],
    ["the file was not stated synthetic", "synthetic", false],
  ] as const)(
    "sends the origin real when %s",
    async (_why, origin, attested) => {
      const t = setup({
        origin,
        document: record({ attested }),
        harness: { decision: { allowed: false, rule: "r", reason: "x" } },
      });
      await t.service.run(ID, 1, "t");
      expect(t.h.destinationRefusals[0]?.context.origin).toBe("real");
    },
  );

  it.each([
    [
      "a provider that is down",
      AiProviderError.fromHttpStatus(503),
      "ai_unavailable",
    ],
    ["a provider that times out", AiProviderError.timeout(), "ai_timed_out"],
    [
      "a key the provider refused (401)",
      AiProviderError.fromHttpStatus(401),
      "ai_key_refused",
    ],
    [
      "a key the provider refused (403)",
      AiProviderError.fromHttpStatus(403),
      "ai_key_refused",
    ],
  ] as const)("ends FAILED for %s with %s", async (_why, error, code) => {
    const provider = new ScriptedProvider([error]);
    const t = setup({ harness: { provider, limits: { maxAttempts: 1 } } });
    expect(await t.service.run(ID, 1, "trace-f")).toBe("failed");
    expect(t.ends).toEqual([
      { status: "FAILED", reasonCode: code, traceId: "trace-f", now: NOW },
    ]);
    expect(t.audits.map((a) => a.name)).toEqual(["read-failed"]);
    expect(t.extractions).toEqual([]);
  });

  it("ends FAILED ai_bad_answer when the model never answers in the shape asked for", async () => {
    const provider = new ScriptedProvider([answer("this is not json")]);
    const t = setup({ harness: { provider } });
    expect(await t.service.run(ID, 1, "t")).toBe("failed");
    expect(t.ends[0]).toMatchObject({
      status: "FAILED",
      reasonCode: "ai_bad_answer",
    });
  });

  it("ends UNSUPPORTED too_many_lines when the model says the PO has more lines than fit", async () => {
    const empty = {
      header: Object.fromEntries(
        [
          "customerName",
          "customerNumber",
          "poNumber",
          "poDate",
          "requiredDate",
          "currency",
          "incoterms",
          "paymentTerms",
          "billTo",
          "shipTo",
          "buyerContact",
        ].map((key) => [
          key,
          { found: false, text: "", at: [], certainty: "unsure" },
        ]),
      ),
      lines: [],
      totals: Object.fromEntries(
        ["subtotal", "tax", "freight", "total"].map((key) => [
          key,
          { found: false, text: "", at: [], certainty: "unsure" },
        ]),
      ),
      warnings: ["too_many_lines"],
    };
    const provider = new ScriptedProvider([
      answer(PO_TYPE_ANSWER),
      answer(JSON.stringify(empty)),
    ]);
    const t = setup({ harness: { provider } });
    expect(await t.service.run(ID, 1, "t")).toBe("unsupported");
    expect(t.ends[0]).toMatchObject({
      status: "UNSUPPORTED",
      reasonCode: "too_many_lines",
    });
    expect(t.audits.map((a) => a.name)).toEqual(["classified", "not-read"]);
  });

  it("ends UNSUPPORTED too_long without calling the model, for a document over the page limit", async () => {
    const pages = rulePages(...Array.from({ length: 7 }, () => ROWS));
    const t = setup({ pages });
    expect(await t.service.run(ID, 1, "t")).toBe("unsupported");
    expect(t.ends[0]).toMatchObject({
      status: "UNSUPPORTED",
      reasonCode: "too_long",
    });
    expect(t.h.rows).toHaveLength(0);
  });

  it("ends UNSUPPORTED no_text_layer without calling the model, for stored pages with no text", async () => {
    const t = setup({ pages: rulePages([]) });
    expect(await t.service.run(ID, 1, "t")).toBe("unsupported");
    expect(t.ends[0]).toMatchObject({
      status: "UNSUPPORTED",
      reasonCode: "no_text_layer",
    });
    expect(t.h.rows).toHaveLength(0);
  });

  it("ends FAILED fields_error when something of ours throws after the claim, and logs the class name only", async () => {
    const t = setup();
    t.repository.pagesOf.mockRejectedValueOnce(
      new TypeError("a page said QB-1001"),
    );
    const logged: unknown[] = [];
    const spy = vi
      .spyOn(
        (
          t.service as unknown as {
            logger: { error: (...a: unknown[]) => void };
          }
        ).logger,
        "error",
      )
      .mockImplementation((...args: unknown[]) => {
        logged.push(args);
      });
    expect(await t.service.run(ID, 1, "t")).toBe("failed");
    spy.mockRestore();
    expect(t.ends[0]).toMatchObject({
      status: "FAILED",
      reasonCode: "fields_error",
    });
    expect(JSON.stringify(logged)).toContain("TypeError");
    expect(JSON.stringify(logged)).not.toContain("QB-1001");
  });

  it("ends FAILED fields_error when the write of the result fails, with no extraction left", async () => {
    const t = setup({ insertThrows: true });
    expect(await t.service.run(ID, 1, "t")).toBe("failed");
    expect(t.extractions).toEqual([]);
    expect(t.ends.map((e) => e.status)).toEqual(["NEEDS_REVIEW", "FAILED"]);
    expect(t.ends[1]?.reasonCode).toBe("fields_error");
    expect(t.audits.map((a) => a.name)).toEqual(["classified", "read-failed"]);
  });

  it("leaves the row to the sweep when the end of a failed run cannot be written either", async () => {
    const t = setup();
    t.repository.pagesOf.mockRejectedValueOnce(new Error("x"));
    t.repository.endFields.mockRejectedValueOnce(new Error("db down"));
    expect(await t.service.run(ID, 1, "t")).toBe("lost");
  });

  it("writes no fields when the row moved on while the model read the fields", async () => {
    const t = setup({ endFields: () => false });
    expect(await t.service.run(ID, 1, "t")).toBe("skipped");
    expect(t.extractions).toEqual([]);
    expect(t.audits.map((a) => a.name)).toEqual(["classified"]);
  });
});

describe("DocumentFieldsService.run, the type first (A-1, ADR 0095)", () => {
  it("stores the type before the PO call, and says on its audit row that the run went on", async () => {
    const t = setup();
    await t.service.run(ID, 1, "trace-t");
    expect(t.classifications).toHaveLength(1);
    expect(t.classifications[0]).toMatchObject({
      runNo: 1,
      mock: true,
      promptVersion: "classify-document/1",
      type: "CUSTOMER_PO",
      certainty: "clear",
      evidence: "exact",
      segmentIds: ["s1"],
    });
    const facts = t.audits[0]?.args[2] as Record<string, unknown>;
    expect(facts).toMatchObject({ type: "CUSTOMER_PO", fieldsNext: true });
    expect(
      t.repository.insertClassification.mock.invocationCallOrder[0],
    ).toBeLessThan(
      t.repository.insertExtraction.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it.each([
    ["a proforma invoice", "PROFORMA INVOICE", "PROFORMA_INVOICE"],
    ["a packing list", "PACKING LIST", "PACKING_LIST"],
    ["a commercial invoice", "COMMERCIAL INVOICE", "SALES_INVOICE"],
    ["an air waybill", "AIR WAYBILL", "AWB"],
    ["a bill of lading", "BILL OF LADING", "BILL_OF_LADING"],
    ["a quotation", "QUOTATION", "OTHER"],
  ] as const)(
    "makes one call and rests %s at NEEDS_REVIEW with no fields (S6)",
    async (_what, title, type) => {
      const t = setup({ pages: rulePages([[[8, title]]]) });
      expect(await t.service.run(ID, 1, "trace-o")).toBe("typed");
      expect(t.h.rows.map((row) => row.context.feature)).toEqual([
        "classify-document",
      ]);
      expect(t.ends).toEqual([
        {
          status: "NEEDS_REVIEW",
          reasonCode: null,
          traceId: "trace-o",
          now: NOW,
        },
      ]);
      expect(t.classifications[0]?.type).toBe(type);
      expect(t.extractions).toEqual([]);
      expect(t.audits.map((a) => a.name)).toEqual(["classified"]);
      expect(t.audits[0]?.args[2]).toMatchObject({ fieldsNext: false });
    },
  );

  it("does not send a customer PO with nothing found to the PO reader (S7)", async () => {
    const provider = new ScriptedProvider([
      typeAnswerOf(
        "CUSTOMER_PO",
        { found: false, text: "", at: [] },
        "probable",
      ),
    ]);
    const t = setup({ harness: { provider } });
    expect(await t.service.run(ID, 1, "t")).toBe("typed");
    expect(provider.requests).toHaveLength(1);
    expect(t.extractions).toEqual([]);
    expect(t.classifications[0]?.reasons).toContain("not_found_on_page");
  });

  it("does not send a customer PO that cites a hidden piece to the PO reader (S7)", async () => {
    const provider = new ScriptedProvider([
      typeAnswerOf("CUSTOMER_PO", {
        found: true,
        text: "PURCHASE ORDER",
        at: ["s1"],
      }),
    ]);
    const t = setup({
      harness: { provider },
      pages: rulePages([[[8, "PURCHASE ORDER", "hidden"]], ...ROWS.slice(1)]),
    });
    expect(await t.service.run(ID, 1, "t")).toBe("typed");
    expect(provider.requests).toHaveLength(1);
    expect(t.extractions).toEqual([]);
    expect(t.classifications[0]?.reasons).toContain("hidden_text");
  });

  it("does not send a customer PO whose cited words name another type to the PO reader (S7)", async () => {
    const provider = new ScriptedProvider([
      typeAnswerOf("CUSTOMER_PO", {
        found: true,
        text: "PACKING LIST",
        at: ["s1"],
      }),
    ]);
    const t = setup({
      harness: { provider },
      pages: rulePages([[[8, "PACKING LIST"]], ...ROWS.slice(1)]),
    });
    expect(await t.service.run(ID, 1, "t")).toBe("typed");
    expect(t.classifications[0]?.reasons).toContain("title_does_not_name_type");
  });

  it("makes no type call for a stored decided customer PO, and reads its fields", async () => {
    const t = setup({
      document: record({
        classification: storedType({
          type: "OTHER",
          decidedType: "CUSTOMER_PO",
          decidedById: "u1",
          decidedAt: NOW,
        }),
      }),
    });
    expect(await t.service.run(ID, 1, "t")).toBe("found");
    expect(t.h.rows.map((row) => row.context.feature)).toEqual(["extract-po"]);
    expect(t.classifications).toEqual([]);
    expect(t.audits.map((a) => a.name)).toEqual(["fields-read"]);
  });

  it("rests a run whose stored type does not go on at NEEDS_REVIEW, with no call and no throw", async () => {
    const t = setup({
      document: record({ classification: storedType({ type: "AWB" }) }),
    });
    expect(await t.service.run(ID, 1, "t")).toBe("typed");
    expect(t.ends[0]).toMatchObject({ status: "NEEDS_REVIEW" });
    expect(t.h.rows).toHaveLength(0);
  });

  it("judges a stored draft again: one stored with a doubtful reason or a low score rests at review", async () => {
    for (const over of [
      { reasons: ["document_hidden_text" as const] },
      { reasons: ["cited_words_not_a_title" as const], confidence: 0.6 },
      { confidence: 0.6 },
    ]) {
      const t = setup({
        document: record({ classification: storedType(over) }),
      });
      expect(await t.service.run(ID, 1, "t"), JSON.stringify(over)).toBe(
        "typed",
      );
      expect(t.h.rows).toHaveLength(0);
    }
  });

  it("ends FAILED ai_bad_answer for an invalid type answer, with nothing stored", async () => {
    const provider = new ScriptedProvider([answer("not json at all")]);
    const t = setup({ harness: { provider } });
    expect(await t.service.run(ID, 1, "t")).toBe("failed");
    expect(t.ends[0]).toMatchObject({
      status: "FAILED",
      reasonCode: "ai_bad_answer",
    });
    expect(t.classifications).toEqual([]);
  });

  it("ends BLOCKED_BY_POLICY at the type call, so no PO call follows and the origin is real", async () => {
    const t = setup({
      document: record({ attested: false }),
      harness: { decision: { allowed: false, rule: "r", reason: "no" } },
    });
    expect(await t.service.run(ID, 1, "t")).toBe("blocked");
    expect(t.h.destinationRefusals).toHaveLength(1);
    expect(t.h.destinationRefusals[0]?.context).toMatchObject({
      feature: "classify-document",
      origin: "real",
    });
    expect(t.classifications).toEqual([]);
  });

  it("ends FAILED ai_daily_limit when the day's ceiling stops the type call", async () => {
    const t = setup({
      harness: {
        provider: new ScriptedProvider([answer(PO_TYPE_ANSWER)]),
        daily: { calls: 100, costUsd: "0.0000" },
      },
    });
    expect(await t.service.run(ID, 1, "t")).toBe("failed");
    expect(t.ends[0]).toMatchObject({
      status: "FAILED",
      reasonCode: "ai_daily_limit",
    });
  });

  it("keeps the type when the PO call fails after it was stored", async () => {
    const provider = new ScriptedProvider([
      answer(PO_TYPE_ANSWER),
      AiProviderError.fromHttpStatus(503),
    ]);
    const t = setup({ harness: { provider, limits: { maxAttempts: 1 } } });
    expect(await t.service.run(ID, 1, "t")).toBe("failed");
    expect(t.classifications).toHaveLength(1);
    expect(t.ends.at(-1)).toMatchObject({
      status: "FAILED",
      reasonCode: "ai_unavailable",
    });
  });

  it("is skipped, with no PO call, when the row moved while the model read the type", async () => {
    const t = setup({ locked: record({ runNo: 2 }) });
    expect(await t.service.run(ID, 1, "t")).toBe("skipped");
    expect(t.h.rows.map((row) => row.context.feature)).toEqual([
      "classify-document",
    ]);
    expect(t.classifications).toEqual([]);
    expect(t.audits).toEqual([]);
  });

  it("writes nothing for a type that does not go on when the row moved", async () => {
    const t = setup({
      pages: rulePages([[[8, "PACKING LIST"]]]),
      endFields: () => false,
    });
    expect(await t.service.run(ID, 1, "t")).toBe("skipped");
    expect(t.classifications).toEqual([]);
    expect(t.audits).toEqual([]);
  });

  it("logs and audits no cited words, file name or answer", async () => {
    const t = setup({ pages: rulePages([[[8, "PACKING LIST"]]]) });
    await t.service.run(ID, 1, "t");
    // The facts of the audit row, which is what the row holds (the first two arguments are the document and the trace).
    const written = JSON.stringify([
      t.audits.map((a) => a.args[2]),
      t.classifications,
    ]);
    expect(written).not.toContain("PACKING LIST");
    expect(written).not.toContain("a-private-name");
  });
});

const PACKING_ROWS: RuleRowSpec[] = [
  [[8, "PACKING LIST"]],
  [[8, "Packing List No.: PL-1001"]],
  [[8, "PO No.: QB-1001"]],
  [
    [6, "Part number"],
    [30, "Description"],
    [62, "Qty"],
    [72, "Cartons"],
  ],
  [
    [6, "QB-A"],
    [30, "A thing"],
    [62, "2"],
    [72, "1"],
  ],
  [
    [50, "Total quantity"],
    [86, "2"],
  ],
];

/** A type a person decided, stored by an earlier run, so that no type call is made. */
const decidedAs = (
  decidedType: StoredClassification["decidedType"],
  type: StoredClassification["type"] = "OTHER",
): DocumentRecord =>
  record({
    classification: storedType({
      type,
      decidedType,
      decidedById: "u1",
      decidedAt: NOW,
    }),
  });

const features = (t: ReturnType<typeof setup>): string[] =>
  t.h.rows.map((row) => row.context.feature);

describe("DocumentFieldsService.run, the reader a person's decision picks (A-2, ADR 0096)", () => {
  it("sends each decided type that is read now to its own feature, and every other type to none (S1)", async () => {
    const feature: Partial<Record<StoredClassification["type"], string>> = {
      CUSTOMER_PO: "extract-po",
      PACKING_LIST: "extract-packing-list",
      PROFORMA_INVOICE: "extract-pi",
      SALES_INVOICE: "extract-invoice",
    };
    const types: StoredClassification["type"][] = [
      "CUSTOMER_PO",
      "PACKING_LIST",
      "PROFORMA_INVOICE",
      "SALES_INVOICE",
      "AWB",
      "BILL_OF_LADING",
      "OTHER",
    ];
    for (const type of types) {
      const t = setup({
        document: decidedAs(type),
        pages: rulePages(type === "PACKING_LIST" ? PACKING_ROWS : ROWS),
      });
      const wanted = (DOCUMENT_TYPES_READ_NOW as readonly string[]).includes(
        type,
      )
        ? feature[type]
        : undefined;
      const outcome = await t.service.run(ID, 1, "t");
      expect(features(t), type).toEqual(wanted === undefined ? [] : [wanted]);
      expect(outcome, type).toBe(wanted === undefined ? "typed" : "found");
      expect(
        t.extractions.map((e) => e.readAs),
        type,
      ).toEqual(wanted === undefined ? [] : [type]);
    }
  });

  it("reads a decided packing list with its own call, and stores it as read as one (S1)", async () => {
    const t = setup({
      document: decidedAs("PACKING_LIST"),
      pages: rulePages(PACKING_ROWS),
    });
    expect(await t.service.run(ID, 1, "trace-pl")).toBe("found");
    expect(features(t)).toEqual(["extract-packing-list"]);
    expect(t.h.rows[0]?.context).toMatchObject({
      promptVersion: "extract-packing-list/1",
      classification: "confidential",
      origin: "synthetic",
      actor: null,
      documentId: ID,
    });
    expect(t.classifications).toEqual([]);
    const [extraction] = t.extractions;
    expect(extraction).toMatchObject({
      readAs: "PACKING_LIST",
      promptVersion: "extract-packing-list/1",
      lineCount: 1,
    });
    expect(extraction?.fields.map((f) => f.id)).toContain("totalQuantity");
    expect(extraction?.fields.map((f) => f.id)).not.toContain("poDate");
    expect(t.audits[0]?.args[2]).toMatchObject({
      readAs: "PACKING_LIST",
      lines: 1,
    });
  });

  it("reads no draft of a packing list, even a clear one stored by an earlier run (S2)", async () => {
    const t = setup({
      document: record({
        classification: storedType({ type: "PACKING_LIST", confidence: 0.98 }),
      }),
      pages: rulePages(PACKING_ROWS),
    });
    expect(await t.service.run(ID, 1, "t")).toBe("typed");
    expect(t.h.rows).toHaveLength(0);
    expect(t.extractions).toEqual([]);
  });

  it("keeps the type when the packing list's field call fails after a person decided it", async () => {
    const provider = new ScriptedProvider([
      AiProviderError.fromHttpStatus(503),
    ]);
    const t = setup({
      document: decidedAs("PACKING_LIST"),
      pages: rulePages(PACKING_ROWS),
      harness: { provider, limits: { maxAttempts: 1 } },
    });
    expect(await t.service.run(ID, 1, "t")).toBe("failed");
    expect(t.ends.at(-1)).toMatchObject({
      status: "FAILED",
      reasonCode: "ai_unavailable",
    });
    expect(t.extractions).toEqual([]);
  });

  it("ends BLOCKED_BY_POLICY at the field call of a stored type, with the origin real and no type call (S12)", async () => {
    const t = setup({
      document: { ...decidedAs("PACKING_LIST"), attested: false },
      pages: rulePages(PACKING_ROWS),
      harness: { decision: { allowed: false, rule: "r", reason: "no" } },
    });
    expect(await t.service.run(ID, 1, "t")).toBe("blocked");
    expect(t.h.destinationRefusals).toHaveLength(1);
    expect(t.h.destinationRefusals[0]?.context).toMatchObject({
      feature: "extract-packing-list",
      origin: "real",
    });
    // The refused call leaves a record that says so, and nothing is sent.
    expect(t.h.rows.map((row) => [row.context.feature, row.status])).toEqual([
      ["extract-packing-list", "refused"],
    ]);
    expect(t.extractions).toEqual([]);
  });
});

describe("DocumentFieldsService.run, the daily ceiling between the two calls (S19)", () => {
  const ok = { calls: 0, costUsd: "0.0000" };
  const full = { calls: 100, costUsd: "0.0000" };

  it("ends FAILED ai_daily_limit at the field call of a PO, keeps the type, and uses nothing", async () => {
    const t = setup({
      harness: {
        provider: new ScriptedProvider([answer(PO_TYPE_ANSWER)]),
        daily: [ok, full],
      },
    });
    expect(await t.service.run(ID, 1, "t")).toBe("failed");
    expect(t.ends.at(-1)).toMatchObject({
      status: "FAILED",
      reasonCode: "ai_daily_limit",
    });
    expect(t.classifications).toHaveLength(1);
    expect(t.h.limitRefusals).toHaveLength(1);
    // The refused call leaves a record that says so, with nothing used.
    expect(
      t.h.rows.map((row) => [row.context.feature, row.status, row.inputTokens]),
    ).toEqual([
      ["classify-document", "ok", expect.any(Number)],
      ["extract-po", "refused", 0],
    ]);
    expect(t.extractions).toEqual([]);
  });

  it("ends a decided packing list's run the same when its one call is refused", async () => {
    const t = setup({
      document: decidedAs("PACKING_LIST"),
      pages: rulePages(PACKING_ROWS),
      harness: { provider: new ScriptedProvider([]), daily: full },
    });
    expect(await t.service.run(ID, 1, "t")).toBe("failed");
    expect(t.ends.at(-1)).toMatchObject({ reasonCode: "ai_daily_limit" });
    expect(t.h.limitRefusals).toHaveLength(1);
    expect(t.h.rows.map((row) => [row.context.feature, row.status])).toEqual([
      ["extract-packing-list", "refused"],
    ]);
  });

  it("ends the same when the day's use cannot be read at the field call", async () => {
    const t = setup({
      harness: {
        provider: new ScriptedProvider([answer(PO_TYPE_ANSWER)]),
        daily: [ok, "unreadable"],
      },
    });
    expect(await t.service.run(ID, 1, "t")).toBe("failed");
    expect(t.ends.at(-1)).toMatchObject({ reasonCode: "ai_daily_limit" });
    expect(t.classifications).toHaveLength(1);
    expect(t.h.limitRefusals).toHaveLength(1);
  });

  it("pays only the field call when it is tried again with the type stored and the day clear", async () => {
    const t = setup({
      document: record({ classification: storedType() }),
    });
    expect(await t.service.run(ID, 1, "t")).toBe("found");
    expect(features(t)).toEqual(["extract-po"]);
    expect(t.classifications).toEqual([]);
  });
});

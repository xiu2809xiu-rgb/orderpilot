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
import type { DocumentAuditor } from "./document-auditor.js";
import { DocumentFieldsService } from "./document-fields.service.js";
import type { DocumentRecord } from "./document-types.js";
import type {
  DocumentRepository,
  FieldsEnd,
  NewExtraction,
} from "./document.repository.js";
import type { IndexedPage } from "./domain/text-layer.js";
import { EXTRACT_PO_FEATURE } from "./domain/extraction/po-prompt.js";
import { poRuleMockScript } from "./po-rule-mock-script.js";

const ID = "0198a3c2-4b1e-7c4a-9f10-2d3e4f5a6b7c";
const NOW = new Date("2026-12-14T08:00:00.000Z");

const ROWS: RuleRowSpec[] = [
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
  deletedAt: null,
  deletedById: null,
  deleteReasonCode: null,
  classification: null,
  extracted: false,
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
}

function setup(options: Setup = {}) {
  const h = harness({ limits: { maxOutputTokens: 8_192 }, ...options.harness });
  h.scripts.register(EXTRACT_PO_FEATURE, poRuleMockScript);
  const ends: FieldsEnd[] = [];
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
    insertExtraction: vi.fn((_id: string, extraction: NewExtraction) => {
      if (options.insertThrows) return Promise.reject(new Error("disk full"));
      extractions.push(extraction);
      return Promise.resolve();
    }),
  };
  const auditor = {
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
  const service = new DocumentFieldsService(
    repository as unknown as DocumentRepository,
    auditor as unknown as DocumentAuditor,
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- an abstract DI token used as an interface: a cast to it is stripped by no-unnecessary-type-assertion
    { now: () => NOW },
    {
      transaction: (work: () => Promise<unknown>) => work(),
    } as unknown as Database,
    h.gateway,
    { dataOrigin: options.origin ?? "synthetic" } as unknown as AppConfig,
  );
  return { service, h, repository, auditor, ends, extractions, audits };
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
    expect(extraction?.lineCount).toBe(1);
    expect(extraction?.fields.find((f) => f.id === "poNumber")?.value).toBe(
      "QB-1001",
    );
    expect(t.audits.map((a) => a.name)).toEqual(["fields-read"]);
    const facts = t.audits[0]?.args[2] as Record<string, unknown>;
    expect(facts).toMatchObject({ lines: 1, mock: true });
    expect(typeof facts.fields).toBe("number");
    expect(typeof facts.toCheck).toBe("number");
    // The gateway wrote one usage row, with the document's id and no actor.
    expect(t.h.rows).toHaveLength(1);
    expect(t.h.rows[0]?.context).toMatchObject({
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
    expect(t.h.rows).toHaveLength(1);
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
    const provider = new ScriptedProvider([answer(JSON.stringify(empty))]);
    const t = setup({ harness: { provider } });
    expect(await t.service.run(ID, 1, "t")).toBe("unsupported");
    expect(t.ends[0]).toMatchObject({
      status: "UNSUPPORTED",
      reasonCode: "too_many_lines",
    });
    expect(t.audits.map((a) => a.name)).toEqual(["not-read"]);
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
    expect(t.audits.map((a) => a.name)).toEqual(["read-failed"]);
  });

  it("leaves the row to the sweep when the end of a failed run cannot be written either", async () => {
    const t = setup();
    t.repository.pagesOf.mockRejectedValueOnce(new Error("x"));
    t.repository.endFields.mockRejectedValueOnce(new Error("db down"));
    expect(await t.service.run(ID, 1, "t")).toBe("lost");
  });

  it("writes nothing when the row moved on while the model answered", async () => {
    const t = setup({ endFields: () => false });
    expect(await t.service.run(ID, 1, "t")).toBe("skipped");
    expect(t.extractions).toEqual([]);
    expect(t.audits).toEqual([]);
  });
});

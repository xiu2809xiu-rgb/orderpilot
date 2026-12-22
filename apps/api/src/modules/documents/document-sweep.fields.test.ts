import { describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../../config/app-config.js";
import type { Database } from "../../database/database.js";
import type { DocumentAuditor } from "./document-auditor.js";
import type { DocumentQueue } from "./document-queue.js";
import type { DocumentEraseService } from "./document-erase.service.js";
import { DocumentSweepService } from "./document-sweep.service.js";
import type { DocumentTextService } from "./document-text.service.js";
import type { DocumentRepository, FieldsEnd } from "./document.repository.js";
import {
  EXTRACTING_GRACE_MS,
  fieldsRunLimitMs,
} from "./domain/document-lifecycle.js";

const ID = "0198a3c2-4b1e-7c4a-9f10-2d3e4f5a6b7c";
const NOW = new Date("2026-12-14T08:00:00.000Z");

function setup(ai = { timeoutMs: 60_000, maxAttempts: 3 }) {
  const befores: Date[] = [];
  const ends: FieldsEnd[] = [];
  const repository = {
    uploadedSince: vi.fn(() => Promise.resolve([])),
    readingSince: vi.fn(() => Promise.resolve([])),
    refusedWithObject: vi.fn(() => Promise.resolve([])),
    extractingUnclaimedSince: vi.fn((before: Date) => {
      befores.push(before);
      return Promise.resolve([{ id: ID, runNo: 1 }]);
    }),
    extractingClaimedSince: vi.fn((before: Date) => {
      befores.push(before);
      return Promise.resolve([{ id: ID, runNo: 2 }]);
    }),
    bumpFieldsRun: vi.fn(() => Promise.resolve(2)),
    visionUnclaimedSince: vi.fn(() => Promise.resolve([])),
    visionClaimedSince: vi.fn(() => Promise.resolve([])),
    findById: vi.fn(() => Promise.resolve({ id: ID, runNo: 2 })),
    expiredForRetention: vi.fn(() => Promise.resolve([])),
    deletedWithObject: vi.fn(() => Promise.resolve([])),
    removeTombstones: vi.fn(() => Promise.resolve(0)),
    endFields: vi.fn((_id: string, _run: number, end: FieldsEnd) => {
      ends.push(end);
      return Promise.resolve(true);
    }),
  };
  const queue = {
    enqueue: vi.fn(),
    enqueueFields: vi.fn(() => Promise.resolve(true)),
  };
  const auditor = { readFailed: vi.fn(() => Promise.resolve()) };
  const service = new DocumentSweepService(
    repository as unknown as DocumentRepository,
    queue as unknown as DocumentQueue,
    auditor as unknown as DocumentAuditor,
    {} as unknown as DocumentTextService,
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- an abstract DI token used as an interface: a cast to it is stripped by no-unnecessary-type-assertion
    { now: () => NOW },
    {
      transaction: (work: () => Promise<unknown>) => work(),
    } as unknown as Database,
    {
      ai,
      documents: {
        vision: { maxPages: 6 },
        retentionDays: 30,
        realRetentionDays: 7,
        uploadsPerHour: 10,
        uploadsPerDay: 50,
      },
    } as unknown as AppConfig,
    {
      purge: vi.fn(),
      finishObject: vi.fn(),
    } as unknown as DocumentEraseService,
  );
  return { service, repository, queue, auditor, befores, ends };
}

describe("the sweep of the fields run", () => {
  it("gives an EXTRACTING row nobody claimed, two minutes after its last change, a new run and a new job", async () => {
    const t = setup();
    const report = await t.service.sweep();
    expect(report.fieldsRequeued).toBe(1);
    expect(t.befores[0]?.getTime()).toBe(NOW.getTime() - EXTRACTING_GRACE_MS);
    expect(t.repository.bumpFieldsRun).toHaveBeenCalledWith(ID, 1);
    expect(t.queue.enqueueFields).toHaveBeenCalledWith(
      ID,
      2,
      expect.stringContaining("sweep-"),
    );
  });

  it("adds no job for a row that was claimed or moved between the look and the bump", async () => {
    const t = setup();
    t.repository.bumpFieldsRun.mockResolvedValueOnce(null as unknown as number);
    const report = await t.service.sweep();
    expect(report.fieldsRequeued).toBe(0);
    expect(t.queue.enqueueFields).not.toHaveBeenCalled();
  });

  it("fails a claimed run past its limit as ai_timed_out, with its audit row", async () => {
    const t = setup();
    const report = await t.service.sweep();
    expect(report.fieldsTimedOut).toBe(1);
    expect(t.befores[1]?.getTime()).toBe(
      NOW.getTime() - fieldsRunLimitMs({ timeoutMs: 60_000, maxAttempts: 3 }),
    );
    expect(t.ends).toEqual([
      expect.objectContaining({ status: "FAILED", reasonCode: "ai_timed_out" }),
    ]);
    expect(t.auditor.readFailed).toHaveBeenCalledWith(
      expect.anything(),
      "ai_timed_out",
      expect.stringContaining("sweep-"),
    );
  });

  it("allows a run two calls, not one: the cut-off is the two-call limit (a type call, then the PO call)", async () => {
    const settings = { timeoutMs: 60_000, maxAttempts: 3 };
    const t = setup(settings);
    await t.service.sweep();
    const cutoff = NOW.getTime() - (t.befores[1]?.getTime() ?? 0);
    expect(fieldsRunLimitMs(settings, 1)).toBeLessThan(cutoff);
    expect(cutoff).toBe(fieldsRunLimitMs(settings, 2));
  });

  it("lets a longer AI_TIMEOUT_MS push the limit back, so a slow model is not failed under it", async () => {
    const slow = setup({ timeoutMs: 120_000, maxAttempts: 3 });
    await slow.service.sweep();
    const quick = setup({ timeoutMs: 60_000, maxAttempts: 3 });
    await quick.service.sweep();
    expect(slow.befores[1]?.getTime()).toBeLessThan(
      quick.befores[1]?.getTime() ?? 0,
    );
  });

  it("writes no audit row when the run ended by itself while the sweep looked", async () => {
    const t = setup();
    t.repository.endFields.mockResolvedValueOnce(false);
    const report = await t.service.sweep();
    expect(report.fieldsTimedOut).toBe(0);
    expect(t.auditor.readFailed).not.toHaveBeenCalled();
  });
});

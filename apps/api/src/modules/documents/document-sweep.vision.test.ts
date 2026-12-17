import { describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../../config/app-config.js";
import type { Database } from "../../database/database.js";
import type { DocumentAuditor } from "./document-auditor.js";
import type { DocumentQueue } from "./document-queue.js";
import type { DocumentEraseService } from "./document-erase.service.js";
import { DocumentSweepService } from "./document-sweep.service.js";
import type { DocumentTextService } from "./document-text.service.js";
import type { DocumentRepository, RunEnd } from "./document.repository.js";
import {
  VISION_GRACE_MS,
  visionRunLimitMs,
} from "./domain/document-lifecycle.js";

const ID = "0198a3c2-4b1e-7c4a-9f10-2d3e4f5a6b7c";
const NOW = new Date("2026-12-16T08:00:00.000Z");

const AI = { timeoutMs: 60_000, maxAttempts: 3 };

function setup(
  ai = AI,
  claimed: { visionPages: number | null; startedAgoMs: number } = {
    visionPages: 1,
    startedAgoMs: visionRunLimitMs(AI, 1) + 1_000,
  },
) {
  const befores: { unclaimed: Date[]; claimed: Date[] } = {
    unclaimed: [],
    claimed: [],
  };
  const ends: RunEnd[] = [];
  const repository = {
    uploadedSince: vi.fn(() => Promise.resolve([])),
    readingSince: vi.fn(() => Promise.resolve([])),
    refusedWithObject: vi.fn(() => Promise.resolve([])),
    extractingUnclaimedSince: vi.fn(() => Promise.resolve([])),
    extractingClaimedSince: vi.fn(() => Promise.resolve([])),
    visionUnclaimedSince: vi.fn((before: Date) => {
      befores.unclaimed.push(before);
      return Promise.resolve([{ id: ID, runNo: 1 }]);
    }),
    visionClaimedSince: vi.fn((before: Date) => {
      befores.claimed.push(before);
      return Promise.resolve([
        {
          id: ID,
          runNo: 2,
          visionPages: claimed.visionPages,
          visionStartedAt: new Date(NOW.getTime() - claimed.startedAgoMs),
        },
      ]);
    }),
    bumpVisionRun: vi.fn(() => Promise.resolve(2)),
    findById: vi.fn(() => Promise.resolve({ id: ID, runNo: 2 })),
    expiredForRetention: vi.fn(() => Promise.resolve([])),
    deletedWithObject: vi.fn(() => Promise.resolve([])),
    removeTombstones: vi.fn(() => Promise.resolve(0)),
    endRun: vi.fn((_id: string, _run: number, end: RunEnd) => {
      ends.push(end);
      return Promise.resolve(true);
    }),
  };
  const queue = {
    enqueue: vi.fn(),
    enqueueFields: vi.fn(),
    enqueueVision: vi.fn(() => Promise.resolve(true)),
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

describe("the sweep of the vision run (ADR 0085)", () => {
  it("fails a lost vision run past visionRunLimitMs as ai_timed_out, with its audit row", async () => {
    const t = setup();
    const report = await t.service.sweep();
    expect(report.visionTimedOut).toBe(1);
    expect(t.befores.claimed[0]?.getTime()).toBe(
      NOW.getTime() - visionRunLimitMs(AI, 1),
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

  it("leaves a six-page run alone that a one-page run would have lost, and counts an unknown size as six", async () => {
    const between = visionRunLimitMs(AI, 1) + 1_000;
    for (const visionPages of [6, null]) {
      const t = setup(AI, { visionPages, startedAgoMs: between });
      const report = await t.service.sweep();
      expect(report.visionTimedOut).toBe(0);
      expect(t.ends).toEqual([]);
    }
  });

  it("gives a vision run nobody claimed a new run and a new job", async () => {
    const t = setup();
    const report = await t.service.sweep();
    expect(report.visionRequeued).toBe(1);
    expect(t.befores.unclaimed[0]?.getTime()).toBe(
      NOW.getTime() - VISION_GRACE_MS,
    );
    expect(t.repository.bumpVisionRun).toHaveBeenCalledWith(ID, 1, NOW);
    expect(t.queue.enqueueVision).toHaveBeenCalledWith(
      ID,
      2,
      expect.stringContaining("sweep-"),
    );
  });

  it("adds no job for a run that was claimed between the look and the bump", async () => {
    const t = setup();
    t.repository.bumpVisionRun.mockResolvedValueOnce(null as unknown as number);
    const report = await t.service.sweep();
    expect(report.visionRequeued).toBe(0);
    expect(t.queue.enqueueVision).not.toHaveBeenCalled();
  });

  it("writes no audit row when the run ended by itself while the sweep looked", async () => {
    const t = setup();
    t.repository.endRun.mockResolvedValueOnce(false);
    const report = await t.service.sweep();
    expect(report.visionTimedOut).toBe(0);
    expect(t.auditor.readFailed).not.toHaveBeenCalled();
  });

  it("lets a longer AI_TIMEOUT_MS push the limit back", async () => {
    const slow = setup({ timeoutMs: 120_000, maxAttempts: 3 });
    await slow.service.sweep();
    const quick = setup();
    await quick.service.sweep();
    expect(slow.befores.claimed[0]?.getTime()).toBeLessThan(
      quick.befores.claimed[0]?.getTime() ?? 0,
    );
  });
});

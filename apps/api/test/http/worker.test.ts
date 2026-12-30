import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { EventHandlers } from "../../src/events/event-handlers.js";
import { SWEEP_QUEUE } from "../../src/modules/workflows/workflow-sweep.job.js";
import { QueueService } from "../../src/queue/queue.service.js";
import { documentsHarness } from "../support/documents-review-harness.js";
import { listen, openLivePage } from "../support/live-page.js";
import { resetTestData } from "../support/reset.js";
import {
  createTestApp,
  createTestWorker,
  type TestApp,
  type TestContext,
} from "../support/test-app.js";

// P-15 step 3 (ADR 0111): two processes of one system, as on the server. The
// API takes the file and the press of a button, and leaves the work in a queue.
// The worker does it. The open pages, which the API holds, hear of it.
// Synthetic data only: a demo document, read by the Mock AI.

const PO = "po-boxed-so-0102.pdf";
const JOBS = {
  DOCUMENT_READ_ENABLED: "true",
  EVENT_DELIVERY_ENABLED: "true",
  WORKFLOW_SWEEP_SECONDS: "3600",
};
/** An API that runs the jobs has read this document well within it. */
const LONG_ENOUGH_MS = 5_000;

describe("an API beside a worker", () => {
  let t: TestApp;
  let worker: TestContext | null = null;
  const h = documentsHarness(() => t);

  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp({ ...JOBS, API_RUNS_JOBS: "false" });
    await listen(t);
  });
  afterAll(async () => {
    await worker?.close();
    await t.close();
  });

  it("leaves the work to the worker, and an open page hears when it is done", async () => {
    const sweeps = () =>
      t.app.get(QueueService).queue(SWEEP_QUEUE).getJobSchedulersCount();
    const { browser, id } = await h.sent(PO);
    await new Promise((resolve) => setTimeout(resolve, LONG_ENOUGH_MS));
    await h.waitFor(browser, id, ["UPLOADED"]);
    expect(await sweeps()).toBe(0);

    // Opened long after the upload, so whatever it hears comes from the worker.
    const page = await openLivePage(t, browser);
    worker = await createTestWorker(JOBS);
    await h.waitFor(browser, id, ["NEEDS_REVIEW"]);
    await vi.waitFor(
      () => {
        expect(page.told()).toContain("documents");
      },
      { timeout: 5_000 },
    );
    expect(await sweeps()).toBe(1);
    page.leave();
  }, 60_000);

  it("stores the event of a confirmed document, and the worker hands it out at once", async () => {
    const heard: string[] = [];
    const listener = (where: string) => ({
      name: `test.${where}`,
      event: "document.confirmed" as const,
      handle: () => {
        heard.push(where);
        return Promise.resolve();
      },
    });
    t.app.get(EventHandlers).register(listener("api"));
    worker?.app.get(EventHandlers).register(listener("worker"));

    const { browser, id } = await h.fresh(PO);
    await h.decideWhatNeedsAPerson(browser, id);
    const { documentVersion } = await h.fieldsOf(browser, id);
    const res = await h.postConfirm(browser, id, documentVersion);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    // Woken by the job, long before the sweep that runs every minute.
    await vi.waitFor(
      () => {
        expect(heard).toEqual(["worker"]);
      },
      { timeout: 10_000 },
    );
  }, 60_000);
});

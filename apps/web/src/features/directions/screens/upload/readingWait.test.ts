import { describe, expect, it } from "vitest";
import { documentView } from "./uploadHarness";
import { waitOfReading, waitOfSending } from "./readingWait";

/** The wait of a stored document, as the server's steps for this status say it. */
function reading(over: Record<string, unknown>) {
  return waitOfReading(
    documentView(over) as Parameters<typeof waitOfReading>[0],
  );
}
const TYPED = { type: "CUSTOMER_PO" };
const pages = (pagesRead: number, pagesTotal: number) => ({
  status: "READING",
  vision: { pagesRead, pagesTotal },
});

describe("a file on its way", () => {
  it("counts the bytes that have left as a part of the first of four steps", () => {
    expect(waitOfSending({ name: "po.pdf", size: 8_000, sent: 2_000 })).toEqual(
      {
        doing: "send",
        done: 0,
        steps: 4,
        share: 0.25,
        count: { of: "bytes", now: 2_000, total: 8_000 },
        running: true,
      },
    );
  });

  it("is being stored once every byte has left, and is not stored until the server says so", () => {
    expect(waitOfSending({ name: "po.pdf", size: 8_000, sent: 8_000 })).toEqual(
      {
        doing: "store",
        done: 0,
        steps: 4,
        share: 0.95,
        count: null,
        running: true,
      },
    );
    // Close to the end it does not run ahead of what comes after.
    expect(
      waitOfSending({ name: "po.pdf", size: 1_000, sent: 999 }).share,
    ).toBe(0.95);
  });

  it("has nothing left to send when the file has no bytes", () => {
    expect(waitOfSending({ name: "po.pdf", size: 0, sent: 0 }).share).toBe(
      0.95,
    );
  });
});

describe("a document that is being read", () => {
  it.each([
    ["waits for its turn", { status: "UPLOADED" }, "turn", 1, false],
    ["has its text read", { status: "READING" }, "text", 1, true],
    ["has its type found", { status: "EXTRACTING" }, "type", 2, true],
    [
      "has its fields read",
      { status: "EXTRACTING", classification: TYPED },
      "fields",
      3,
      true,
    ],
  ])("%s", (_name, view, doing, done, running) => {
    expect(reading(view)).toEqual({
      doing,
      done,
      steps: 4,
      share: 0,
      count: null,
      running,
    });
  });

  it("counts the pages of a scan that a model reads, and says which it is at", () => {
    expect(reading(pages(1, 4))).toEqual({
      doing: "pages",
      done: 1,
      steps: 4,
      share: 0.25,
      count: { of: "pages", now: 2, total: 4 },
      running: true,
    });
    // All pages are read and the server has not gone on yet.
    expect(reading(pages(4, 4))).toMatchObject({
      share: 1,
      count: { now: 4, total: 4 },
    });
  });

  it("counts them from two pages on", () => {
    expect(reading(pages(0, 2))).toMatchObject({
      doing: "pages",
      share: 0,
      count: { now: 1, total: 2 },
    });
  });

  it("has no pages to count for a single picture", () => {
    expect(reading(pages(0, 1))).toMatchObject({
      doing: "picture",
      share: 0,
      count: null,
    });
  });
});

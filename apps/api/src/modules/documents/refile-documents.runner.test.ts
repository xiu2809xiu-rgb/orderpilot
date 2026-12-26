import { describe, expect, it } from "vitest";
import type { FilingPage } from "./document-filing.service.js";
import { refileAll } from "./refile-documents.runner.js";

/** A fake set of ids that a first run writes and a second run finds right. */
function fakeRebuild(ids: readonly string[], firstRun: { value: boolean }) {
  return (afterId: string | null, size: number): Promise<FilingPage> => {
    const start = afterId === null ? 0 : ids.indexOf(afterId) + 1;
    const page = ids.slice(start, start + size);
    return Promise.resolve({
      scanned: page.length,
      written: firstRun.value ? page.length : 0,
      next: page.length === size ? (page[page.length - 1] ?? null) : null,
    });
  };
}

describe("refileAll", () => {
  const ids = ["a", "b", "c", "d", "e"];

  it("visits every document across the pages, the last page included", async () => {
    const report = await refileAll(fakeRebuild(ids, { value: true }), 2);
    expect(report).toEqual({ scanned: 5, written: 5, pages: 3 });
  });

  it("writes nothing the second time", async () => {
    const first = { value: true };
    const rebuild = fakeRebuild(ids, first);
    await refileAll(rebuild, 2);
    first.value = false;
    expect(await refileAll(rebuild, 2)).toEqual({
      scanned: 5,
      written: 0,
      pages: 3,
    });
  });

  it("finishes at once when there is no document", async () => {
    expect(await refileAll(fakeRebuild([], { value: true }), 200)).toEqual({
      scanned: 0,
      written: 0,
      pages: 1,
    });
  });
});

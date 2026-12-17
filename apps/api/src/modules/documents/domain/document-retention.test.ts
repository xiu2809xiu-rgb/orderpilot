import { describe, expect, it } from "vitest";
import { DocumentRetention } from "./document-retention.js";

// A fixed moment: nothing here depends on the day the test runs.
const NOW = new Date("2026-12-17T04:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const at = (offsetMs: number): Date => new Date(NOW.getTime() + offsetMs);

describe("DocumentRetention", () => {
  const retention = new DocumentRetention({ attested: 30, notAttested: 7 });

  it("keeps an upload created exactly at its cutoff, and removes one a millisecond older", () => {
    expect(
      retention.isDue({ attested: true, createdAt: at(-30 * DAY) }, NOW),
    ).toBe(false);
    expect(
      retention.isDue({ attested: true, createdAt: at(-30 * DAY - 1) }, NOW),
    ).toBe(true);
    expect(
      retention.isDue({ attested: true, createdAt: at(-30 * DAY + 1) }, NOW),
    ).toBe(false);
  });

  it("uses the shorter life for an upload nobody stated to be synthetic", () => {
    const eightDaysOld = at(-8 * DAY);
    expect(
      retention.isDue({ attested: false, createdAt: eightDaysOld }, NOW),
    ).toBe(true);
    expect(
      retention.isDue({ attested: true, createdAt: eightDaysOld }, NOW),
    ).toBe(false);
    expect(
      retention.isDue({ attested: false, createdAt: at(-7 * DAY) }, NOW),
    ).toBe(false);
    expect(
      retention.isDue({ attested: false, createdAt: at(-7 * DAY - 1) }, NOW),
    ).toBe(true);
  });

  it("removes nothing of a kind whose days are 0", () => {
    const off = new DocumentRetention({ attested: 0, notAttested: 0 });
    const ancient = at(-3000 * DAY);
    expect(off.isDue({ attested: true, createdAt: ancient }, NOW)).toBe(false);
    expect(off.isDue({ attested: false, createdAt: ancient }, NOW)).toBe(false);
    expect(off.cutoffs(NOW)).toEqual({
      attestedBefore: null,
      notAttestedBefore: null,
    });
  });

  it("switches one kind off without the other", () => {
    const onlyReal = new DocumentRetention({ attested: 0, notAttested: 7 });
    expect(
      onlyReal.isDue({ attested: true, createdAt: at(-400 * DAY) }, NOW),
    ).toBe(false);
    expect(
      onlyReal.isDue({ attested: false, createdAt: at(-8 * DAY) }, NOW),
    ).toBe(true);
  });

  it("gives the cutoffs as moments the repository's query compares with", () => {
    expect(retention.cutoffs(NOW)).toEqual({
      attestedBefore: at(-30 * DAY),
      notAttestedBefore: at(-7 * DAY),
    });
  });
});

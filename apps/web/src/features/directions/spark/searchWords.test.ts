import type { DocumentSearch } from "@orderpilot/shared";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import { searchWords } from "./searchWords";

beforeAll(async () => {
  await i18n.loadNamespaces(["directions-spark", "documents"]);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const saidOf = (asked: DocumentSearch): string =>
  searchWords(i18n.getFixedT(null, "directions-spark"), asked);

const between = (from: string, to: string): DocumentSearch => ({
  documentDateFrom: from,
  documentDateTo: to,
});

describe("what a search was for, in words", () => {
  it.each<[string, DocumentSearch]>([
    ["Packing list", { type: "PACKING_LIST" }],
    ["PK-5512", { search: "PK-5512" }],
    ["Needs review", { state: "needs_review" }],
    ["Customer PO, Quillon", { search: "Quillon", type: "CUSTOMER_PO" }],
    [
      "Packing list, PO 4500123, Confirmed, December 2026",
      {
        search: "PO 4500123",
        type: "PACKING_LIST",
        state: "confirmed",
        ...between("2026-12-01", "2026-12-31"),
      },
    ],
  ])("is %j, as the Documents page names its filters", (words, asked) => {
    expect(saidOf(asked)).toBe(words);
  });

  it("is the newest uploads when nothing was asked for", () => {
    expect(saidOf({})).toBe("Newest uploads");
  });

  it("names a whole month, and says both days of any other time", () => {
    expect(saidOf(between("2026-02-01", "2026-02-28"))).toBe("February 2026");
    expect(saidOf(between("2028-02-01", "2028-02-29"))).toBe("February 2028");
    for (const [words, from, to] of [
      ["1 Feb 2028 to 28 Feb 2028", "2028-02-01", "2028-02-28"],
      ["2 Dec 2026 to 31 Dec 2026", "2026-12-02", "2026-12-31"],
      ["1 Nov 2026 to 31 Dec 2026", "2026-11-01", "2026-12-31"],
      ["1 Dec 2026 to 31 Dec 2027", "2026-12-01", "2027-12-31"],
      ["14 Dec 2026", "2026-12-14", "2026-12-14"],
    ] as const) {
      expect(saidOf(between(from, to))).toBe(words);
    }
  });

  it("names the same month on a computer west of Greenwich", async () => {
    vi.stubEnv("TZ", "America/Los_Angeles");
    // There it is still November when December begins in Greenwich.
    expect(new Date("2026-12-01T00:00:00Z").getMonth()).toBe(10);
    vi.resetModules();
    const { searchWords: there } = await import("./searchWords");
    const t = i18n.getFixedT(null, "directions-spark");
    expect(there(t, between("2026-12-01", "2026-12-31"))).toBe("December 2026");
  });

  it("says which end is open", () => {
    expect(saidOf({ documentDateFrom: "2026-11-01" })).toBe(
      "1 Nov 2026 or later",
    );
    expect(saidOf({ documentDateTo: "2026-11-30" })).toBe(
      "30 Nov 2026 or earlier",
    );
  });
});

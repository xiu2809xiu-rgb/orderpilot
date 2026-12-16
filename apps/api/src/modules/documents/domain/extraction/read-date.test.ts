import { describe, expect, it } from "vitest";
import { readDate } from "./read-date.js";

const OCT_30 = "2026-10-30";

describe("reading a printed date", () => {
  it.each([
    ["30 Oct 2026", OCT_30],
    ["02 Nov 2026", "2026-11-02"],
    ["2 November 2026", "2026-11-02"],
    ["30-Oct-2026", OCT_30],
    ["30/Oct/2026", OCT_30],
    ["30.Oct.2026", OCT_30],
    ["30th Oct 2026", OCT_30],
    ["30 Oct, 2026", OCT_30],
    ["30 OCT 2026", OCT_30],
    ["Oct 30, 2026", OCT_30],
    ["October 30th, 2026", OCT_30],
    ["Oct. 30 2026", OCT_30],
    ["Sept 3 2026", "2026-09-03"],
    ["Friday, 30 October 2026", OCT_30],
    ["Fri 30 Oct 2026", OCT_30],
    ["2026-10-30", OCT_30],
    ["2026/10/30", OCT_30],
    ["2026.10.30", OCT_30],
    ["30/10/2026", OCT_30],
    ["30.10.2026", OCT_30],
    ["30-10-2026", OCT_30],
    ["10/30/2026", OCT_30],
    ["05/05/2026", "2026-05-05"],
    ["30/10/26", OCT_30],
    ["30-Oct-26", OCT_30],
    ["29 Feb 2028", "2028-02-29"],
    ["29 Feb 2000", "2000-02-29"],
    ["  30 \u00A0Oct\u00A02026 ", OCT_30],
    ["30\u0085Oct\u00852026", OCT_30],
    ["Oct\u202830, 2026", OCT_30],
    ["Fri,\u0085 30 Oct 2026", OCT_30],
  ])("reads every written form of a date: %s", (printed, value) => {
    expect(readDate(printed)).toEqual({ ok: true, value, fromSymbol: false });
  });

  it("leaves a day and a month that read two ways empty (AC 2)", () => {
    for (const printed of [
      "03/04/2026",
      "03.04.2026",
      "3-4-26",
      "12/11/2026",
    ]) {
      expect(readDate(printed), printed).toEqual({
        ok: false,
        problem: "date_ambiguous",
      });
    }
  });

  it("refuses what is not one date", () => {
    for (const printed of [
      "31/02/2026",
      "29 Feb 2026",
      "29 Feb 2100",
      "13/13/2026",
      "30 Oct 1999",
      "30 Oct 2100",
      "Date: 02 Nov 2026",
      "02 Nov 2026 10:30",
      "Oct 2026",
      "30 Octember 2026",
      "2026-13-01",
      "2026-10-32",
      "0/0/2026",
      "",
    ]) {
      expect(readDate(printed), printed).toEqual({
        ok: false,
        problem: "bad_format",
      });
    }
  });
});

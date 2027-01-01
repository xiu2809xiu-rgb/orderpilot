import { describe, expect, it } from "vitest";
import { sparkInstructions } from "./domain/spark-instructions.js";
import { datesIn, todayIn } from "./spark-mock-dates.js";
import { wordsOf } from "./spark-mock-words.js";

/** The first and the last day that a sentence names, or null. An open end is "". */
function daysIn(sentence: string, today: string | null = "2027-01-01") {
  const { days } = datesIn(wordsOf(sentence), today);
  return (
    days && [days.documentDateFrom ?? "", days.documentDateTo ?? ""].join(" ")
  );
}

/** The words that were taken for a time. */
function timeWordsIn(sentence: string, today: string | null = "2027-01-01") {
  const words = wordsOf(sentence);
  const { used } = datesIn(words, today);
  return [...used].map((at) => words[at]?.low).join(" ");
}

const DECEMBER = "2026-12-01 2026-12-31";

describe("the day it is", () => {
  it("is read from the instructions, where Spark writes the day in Singapore", () => {
    // Half past four in the afternoon of the day before, in London.
    const now = new Date("2026-12-31T16:30:00Z");
    expect(todayIn(sparkInstructions(now))).toBe("2027-01-01");
    expect(todayIn("Keep answers short.")).toBeNull();
  });
});

describe("a month", () => {
  it("is the latest one that has begun, on both sides of the new year", () => {
    expect(daysIn("in December", "2027-01-01")).toBe(DECEMBER);
    expect(daysIn("in December", "2026-12-31")).toBe(DECEMBER);
    expect(daysIn("in December", "2026-12-01")).toBe(DECEMBER);
    expect(daysIn("in December", "2026-11-30")).toBe("2025-12-01 2025-12-31");
    expect(daysIn("in January", "2027-01-01")).toBe("2027-01-01 2027-01-31");
    expect(daysIn("in January", "2026-12-31")).toBe("2026-01-01 2026-01-31");
  });

  it("is the one of the year that was said, to its last day", () => {
    expect(daysIn("in December 2025")).toBe("2025-12-01 2025-12-31");
    expect(daysIn("dated Feb 2028")).toBe("2028-02-01 2028-02-29");
    expect(daysIn("for sept. 2026")).toBe("2026-09-01 2026-09-30");
  });

  it("is over when it is called the last one", () => {
    expect(daysIn("last December", "2027-01-01")).toBe(DECEMBER);
    expect(daysIn("last December", "2026-12-31")).toBe("2025-12-01 2025-12-31");
    expect(daysIn("this December", "2026-12-31")).toBe(DECEMBER);
  });

  it("is a month and no verb: 'May I', and 'invoices for May'", () => {
    expect(daysIn("May I see the invoices")).toBeNull();
    expect(daysIn("Show the invoices for May")).toBe("2026-05-01 2026-05-31");
    expect(daysIn("Show me May's invoices")).toBe("2026-05-01 2026-05-31");
    expect(daysIn("They march on")).toBeNull();
    // With a date beside it, it is no verb either.
    expect(daysIn("5 May")).toBe("2026-05-05 2026-05-05");
  });
});

describe("a day", () => {
  it("is read in the ways people write it, the date before the month", () => {
    for (const [written, day] of [
      ["dated 14 December", "2026-12-14"],
      ["on the 14th of December 2025", "2025-12-14"],
      ["December 14, 2025", "2025-12-14"],
      ["Dec 1st", "2026-12-01"],
      ["2026-12-14", "2026-12-14"],
      ["14/12/2026", "2026-12-14"],
      ["1.2.2026", "2026-02-01"],
      ["dated today", "2027-01-01"],
      ["from yesterday", "2026-12-31"],
    ] as const) {
      expect(daysIn(written), written).toBe(`${day} ${day}`);
    }
  });

  it("is the latest one that has begun when no year was said", () => {
    expect(daysIn("on 2 January", "2027-01-01")).toBe("2026-01-02 2026-01-02");
    expect(daysIn("on 1 January", "2027-01-01")).toBe("2027-01-01 2027-01-01");
  });

  it("is not made up: no month 13, no day 0, and 31 November is only November", () => {
    expect(daysIn("on 31 November")).toBe("2026-11-01 2026-11-30");
    for (const written of [
      "2026-13-01",
      "2026-02-29",
      "00/12/2026",
      "32/12/2026",
      "14/00/2026",
    ]) {
      expect(daysIn(written), written).toBeNull();
    }
  });

  it("is no printed date when the word only says that something is wanted soon", () => {
    expect(daysIn("I need the invoice today")).toBeNull();
    expect(daysIn("Show me today's POs")).toBeNull();
    expect(daysIn("the invoices from today's mail")).toBeNull();
  });
});

describe("a week, a month and a year that are told from today", () => {
  it("counts a week from Monday to Sunday", () => {
    // 1 January 2027 is a Friday.
    expect(daysIn("this week")).toBe("2026-12-28 2027-01-03");
    expect(daysIn("last week")).toBe("2026-12-21 2026-12-27");
    expect(daysIn("this week", "2027-01-03")).toBe("2026-12-28 2027-01-03");
    expect(daysIn("this week", "2027-01-04")).toBe("2027-01-04 2027-01-10");
  });

  it("knows the month before January, and the year before this one", () => {
    expect(daysIn("this month")).toBe("2027-01-01 2027-01-31");
    expect(daysIn("last month")).toBe(DECEMBER);
    expect(daysIn("last month", "2026-12-31")).toBe("2026-11-01 2026-11-30");
    expect(daysIn("this year")).toBe("2027-01-01 2027-12-31");
    expect(daysIn("last year")).toBe("2026-01-01 2026-12-31");
  });

  it("takes a number for a year only where a time can stand", () => {
    expect(daysIn("in 2025")).toBe("2025-01-01 2025-12-31");
    expect(daysIn("invoices 2025")).toBe("2025-01-01 2025-12-31");
    expect(daysIn("PO 2025")).toBeNull();
  });
});

describe("an end that stays open", () => {
  it("follows the word before the time", () => {
    for (const [said, days] of [
      ["since November", "2026-11-01 "],
      ["after November", "2026-12-01 "],
      ["after 31 December 2026", "2027-01-01 "],
      ["before December", " 2026-11-30"],
      ["until December", " 2026-12-31"],
      ["till 5 December", " 2026-12-05"],
      ["by 5 December", " 2026-12-05"],
      ["to 5 December", " 2026-12-05"],
      ["since last week", "2026-12-21 "],
    ] as const) {
      expect(daysIn(said), said).toBe(days);
    }
  });
});

describe("two times that are joined", () => {
  it("runs from the first to the last of them, whatever joins them", () => {
    for (const said of [
      "between 1 and 15 December",
      "from 1 to 15 December",
      "from 1 December to 15 December",
      "dated 1 December - 15 December 2026",
      "1st until 15th of December",
      "1/12/2026 to 15/12/2026",
      "in 1 till 15 December",
    ]) {
      expect(daysIn(said), said).toBe("2026-12-01 2026-12-15");
    }
    expect(daysIn("in October and November")).toBe("2026-10-01 2026-11-30");
    expect(daysIn("from 14 to 14 December")).toBe("2026-12-14 2026-12-14");
  });

  it("begins with the latest start that has begun, and ends with the next end after it", () => {
    expect(daysIn("from 28 December to 3 January")).toBe(
      "2026-12-28 2027-01-03",
    );
    // On 10 December the fifteenth is still to come, and it is meant all the same.
    expect(daysIn("from 1 to 15 December", "2026-12-10")).toBe(
      "2026-12-01 2026-12-15",
    );
    expect(daysIn("from November until today")).toBe("2026-11-01 2027-01-01");
  });

  it("takes a year that was said once for both", () => {
    expect(daysIn("from October to December 2025")).toBe(
      "2025-10-01 2025-12-31",
    );
    expect(daysIn("from December to January 2026")).toBe(
      "2025-12-01 2026-01-31",
    );
    expect(daysIn("from November 2025 to January")).toBe(
      "2025-11-01 2026-01-31",
    );
    expect(daysIn("between 1 and 15 December 2025")).toBe(
      "2025-12-01 2025-12-15",
    );
  });

  it("is not one when the days stand the wrong way round, or when one of them is no time", () => {
    expect(daysIn("from 15/12/2026 to 1/12/2026")).toBe(
      "2026-12-15 2026-12-15",
    );
    expect(daysIn("from December to Quillon")).toBe(DECEMBER);
    expect(daysIn("invoices to December")).toBe(" 2026-12-31");
  });
});

describe("the words that speak of a time", () => {
  it("are those of the time that was placed, with the word before it", () => {
    expect(timeWordsIn("the invoices from 1 to 15 December please")).toBe(
      "from 1 to 15 december",
    );
    expect(timeWordsIn("the invoices since November from Quillon")).toBe(
      "since november",
    );
  });

  it("end where the time does, in every way to say one", () => {
    for (const time of [
      "this week",
      "last week",
      "this month",
      "last month",
      "this year",
      "last year",
      "last december",
      "in december",
      "in december 2025",
      "in 2026",
      "of 2026-12-14",
      "of 14/12/2026",
      "from today",
      "from yesterday",
      "dated 14 december",
      "dated 14th of december 2026",
      "dated december 14",
      "since 14 december",
      "after december",
      "before december 2026",
      "until december",
      "between 1 and 15 december",
      "from october to december 2025",
    ]) {
      const sentence = `the invoices ${time} from Quillon`;
      expect(timeWordsIn(sentence), sentence).toBe(time);
    }
  });

  it("are named, and nothing is placed, when the rules cannot follow them", () => {
    for (const [said, words] of [
      ["invoices of the last quarter", "quarter"],
      ["what came in recently", "recently"],
      ["three days ago", "days ago"],
      ["in Q4", "q4"],
      ["invoices from Monday", "monday"],
    ] as const) {
      expect(daysIn(said), said).toBeNull();
      expect(timeWordsIn(said), said).toBe(words);
    }
  });

  it("are not placed either when nobody said which day it is", () => {
    expect(daysIn("in December 2026", null)).toBeNull();
    expect(timeWordsIn("in December 2026", null)).toBe("december");
    expect(timeWordsIn("May I see them", null)).toBe("");
  });

  it("are none in a sentence without a time", () => {
    expect(timeWordsIn("the invoices from Quillon")).toBe("");
  });
});

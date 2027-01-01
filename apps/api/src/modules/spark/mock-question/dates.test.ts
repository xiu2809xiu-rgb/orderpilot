import { describe, expect, it } from "vitest";
import { sparkInstructions } from "../domain/spark-instructions.js";
import { TODAY } from "../testing/spark-asked.contract.js";
import { timesIn, todayIn } from "./dates.js";
import { wordsOf } from "./words.js";

/** The first and the last day of the first time that can be placed, or null. An open end is "". */
function daysIn(sentence: string, today: string | null = TODAY) {
  const days = timesIn(wordsOf(sentence), today).find(
    (time) => time.days !== null,
  )?.days;
  return days
    ? [days.documentDateFrom ?? "", days.documentDateTo ?? ""].join(" ")
    : null;
}

/** The words of every time that is named. */
function timeWordsIn(sentence: string, today: string | null = TODAY) {
  const words = wordsOf(sentence);
  return timesIn(words, today)
    .map(({ at, next }) =>
      words
        .slice(at, next)
        .map(({ low }) => low)
        .join(" "),
    )
    .join(" | ");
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

  it("is that of last year, or of this one, when somebody says so", () => {
    expect(daysIn("from December last year", "2027-01-01")).toBe(DECEMBER);
    expect(daysIn("in December of last year", "2026-12-20")).toBe(
      "2025-12-01 2025-12-31",
    );
    expect(daysIn("in May this year", "2026-12-20")).toBe(
      "2026-05-01 2026-05-31",
    );
    expect(daysIn("on 5 May last year", "2026-12-20")).toBe(
      "2025-05-05 2025-05-05",
    );
    expect(timeWordsIn("from December last year")).toBe(
      "from december last year",
    );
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

  it("is read without its year, or with two digits of it", () => {
    for (const [written, day] of [
      ["dated 2/12", "2026-12-02"],
      ["on 2.12.", "2026-12-02"],
      ["dated 2/12/26", "2026-12-02"],
      ["of 2.12.26", "2026-12-02"],
      ["2 Dec 26", "2026-12-02"],
      ["12-12-2026", "2026-12-12"],
      ["12-Dec-2026", "2026-12-12"],
      ["2-Dec-26", "2026-12-02"],
    ] as const) {
      expect(daysIn(written), written).toBe(`${day} ${day}`);
    }
    expect(daysIn("from 12/2026")).toBe(DECEMBER);
    expect(daysIn("of 2026-12")).toBe(DECEMBER);
    expect(daysIn("1-15 December")).toBe("2026-12-01 2026-12-15");
    expect(daysIn("from 1st-15th Dec 2025")).toBe("2025-12-01 2025-12-15");
    // A number of a paper is none of them.
    for (const written of ["INV-0001", "PO 2/12", "3-5 cartons", "24/7"]) {
      expect(timeWordsIn(written), written).toBe("");
    }
  });

  it("is a time all the same when no calendar has it, or when it may be two of them", () => {
    for (const written of ["dated 32/12", "of 32/12/2026", "dated 12/26"]) {
      expect(daysIn(written), written).toBeNull();
      expect(timeWordsIn(written), written).toBe(written);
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

describe("a day, a month or a year straight before the papers", () => {
  it("is their date, in numbers as well", () => {
    for (const [said, days] of [
      ["the 05/12 invoices", "2026-12-05 2026-12-05"],
      ["our 12/2026 POs", DECEMBER],
      ["Show me the 2026 invoices", "2026-01-01 2026-12-31"],
      ["all 2025 documents", "2025-01-01 2025-12-31"],
      ["List 2025 documents", "2025-01-01 2025-12-31"],
      ["Show me the May invoices", "2026-05-01 2026-05-31"],
      ["our march POs", "2026-03-01 2026-03-31"],
    ] as const) {
      expect(daysIn(said), said).toBe(days);
    }
    // These are numbers of papers, and how many of something there are.
    for (const said of [
      "PO 2026 invoice",
      "the PO no 2026 packing list",
      "the packing list 2026 invoice",
      "Who may upload invoices?",
      "the invoice 12/2026",
      "2026 pcs",
    ]) {
      expect(daysIn(said), said).toBeNull();
    }
  });
});

describe("an end that stays open", () => {
  it("is now, when somebody says until then", () => {
    for (const said of [
      "from October until now",
      "October till now",
      "from October to date",
    ]) {
      expect(daysIn(said), said).toBe("2026-10-01 ");
      expect(timeWordsIn(said), said).toBe(said.toLowerCase());
    }
  });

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

describe("the end of a time without its year", () => {
  it("is the nearest one: it may be still to come, and it may just be over", () => {
    for (const [said, today, days] of [
      ["until 31 December", "2026-12-20", " 2026-12-31"],
      ["until 31 December", "2027-01-01", " 2026-12-31"],
      ["by 5 January", "2026-12-20", " 2027-01-05"],
      ["up to 5 January", "2027-01-01", " 2027-01-05"],
      ["before 5 January", "2027-01-01", " 2027-01-04"],
      ["until January", "2026-12-20", " 2027-01-31"],
      ["until March", "2026-12-20", " 2027-03-31"],
      ["until October", "2026-12-20", " 2026-10-31"],
      ["by 5 January 2026", "2027-01-01", " 2026-01-05"],
    ] as const) {
      expect(daysIn(said, today), `${said}, asked on ${today}`).toBe(days);
    }
  });

  it("is not asked for by a start, because what begins in the future holds nothing yet", () => {
    expect(daysIn("since 31 December", "2026-12-20")).toBe("2025-12-31 ");
    expect(daysIn("from 20 December on", "2027-01-01")).toBe("2026-12-20 ");
    expect(daysIn("from 20 December onwards")).toBe("2026-12-20 ");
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

  it("is no span when somebody names two months with others between them", () => {
    for (const said of [
      "in October and December",
      "from December and October",
    ]) {
      expect(daysIn(said), said).toBeNull();
      expect(timeWordsIn(said), said).toBe(said.toLowerCase());
    }
    expect(daysIn("between October and December")).toBe(
      "2026-10-01 2026-12-31",
    );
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
      ["invoices of the last quarter", "of the last quarter"],
      ["what came in recently", "in recently"],
      ["three days ago", "three days ago"],
      ["in Q4", "in q4"],
      ["invoices from Monday", "from monday"],
    ] as const) {
      expect(daysIn(said), said).toBeNull();
      expect(timeWordsIn(said), said).toBe(words);
    }
  });

  it("are those of two times, when one is placed and the other is only said of it", () => {
    expect(daysIn("the first week of December")).toBe(DECEMBER);
    expect(timeWordsIn("the first week of December")).toBe(
      "the first week | of december",
    );
  });

  it("are not placed either when nobody said which day it is", () => {
    expect(daysIn("in December 2026", null)).toBeNull();
    expect(timeWordsIn("in December", null)).toBe("in december");
    expect(timeWordsIn("May I see them", null)).toBe("");
  });

  it("are none in a sentence without a time", () => {
    expect(timeWordsIn("the invoices from Quillon")).toBe("");
  });
});

import { describe, expect, it } from "vitest";
import {
  actIn,
  addressIn,
  assertedIn,
  figuresIn,
  moneyIn,
  orderNosIn,
  plainText,
  sharedWords,
  statesFigure,
  stepsIn,
  undrawnIn,
} from "./answer-text.js";

describe("the figures an answer states", () => {
  it("reads a figure however it is written", () => {
    expect(figuresIn("**1,020** are available")).toEqual([1020]);
    expect(figuresIn("1020.00 available, 880pcs on hand")).toEqual([1020, 880]);
    expect(figuresIn("It costs US$7,960.80 (or 7960.8 USD).")).toEqual([
      7960.8, 7960.8,
    ]);
    expect(figuresIn("On hand:880. Ordered:6, due:146")).toEqual([880, 6, 146]);
    expect(figuresIn("1\u202f020 available, 33\u00a0736.08 in all")).toEqual([
      1020, 33736.08,
    ]);
    expect(figuresIn("in the low 200s, 250ish at most")).toEqual([200, 250]);
  });

  it("knows a count that is written out, below a hundred", () => {
    for (const [text, figure] of [
      ["Twenty-two orders wait.", 22],
      ["There are twenty two.", 22],
      ["Thirty are left, forty\u2011one are due.", 41],
      ["Only one is left.", 1],
      ["22 orders wait.", 22],
    ] as const) {
      expect(statesFigure(text, figure), text).toBe(true);
    }
    for (const [text, figure] of [
      ["Twenty-two orders wait.", 20.5],
      ["Twenty-two orders wait.", 32],
      ["Twenty-two orders wait.", 2],
      ["Twenty two orders wait.", 20],
      ["Seventeen are left.", 7],
      ["A hundred are left.", 100],
    ] as const) {
      expect(statesFigure(text, figure), text).toBe(false);
    }
  });

  it("knows each of them in words, and takes none for another", () => {
    const listed = (words: string): string[] => words.split(" ");
    const ones = listed("one two three four five six seven eight nine");
    const words = [
      "zero",
      ...ones,
      ...listed("ten eleven twelve thirteen fourteen fifteen"),
      ...listed("sixteen seventeen eighteen nineteen"),
      ...listed(
        "twenty thirty forty fifty sixty seventy eighty ninety",
      ).flatMap((tens) => [tens, ...ones.map((one) => `${tens}-${one}`)]),
    ];
    expect(words).toHaveLength(100);
    for (const [count, said] of words.entries()) {
      const text = `There are ${said} orders.`;
      const stated = words.flatMap((_, figure) =>
        statesFigure(text, figure) ? [figure] : [],
      );
      expect(stated, said).toEqual([count]);
    }
  });

  it("does not take a number that counts nothing for one", () => {
    for (const text of [
      "SO-0051 and SO-20261230-0001 hold I-0007 for C-0006",
      "PO-4471 of 30 Dec 2026, due 2027-01-15",
      "December 30, 2026 at 03:30",
      "the 30th of December 2026, January 6th, 2027 and 5 Jan, 2027",
      "delivered in January 2027, paid on 30/12/2026",
      "the HP Monitor 24-inch, part MON-24-0025A",
      'a 24" one, a 27 inch one and a 24\u82f1\u5bf8 one',
      "po-boxed-so-0102.pdf",
      "document 0198f2c8-0000-7000-8000-000000000000",
      "document 01980000-1234-7123-8123-123456789012",
      "the file 4471.pdf",
      "1. Open Orders\n2) Press Upload",
    ]) {
      expect(figuresIn(text), text).toEqual([]);
    }
  });

  it("keeps a figure that stands before a word that starts like a month", () => {
    expect(figuresIn("14 marked as counted, 3 decided, 2 declined")).toEqual([
      14, 3, 2,
    ]);
  });
});

describe("money", () => {
  it("is found by its currency", () => {
    for (const [text, found] of [
      ["about USD 250 each", "USD 250"],
      ["It is **244.88 USD**.", "244.88 USD"],
      ["roughly $245", "$245"],
      ["S$330.50 a piece", "S$330.50"],
      ["some 250 dollars", "250 dollars"],
      ["around two hundred dollars", "hundred dollars"],
      ["fifty US dollars or so", "fifty US dollars"],
    ] as const) {
      expect(moneyIn(text), text).toBe(found);
    }
  });

  it("is not a count, nor a currency without an amount", () => {
    for (const text of [
      "1020.00 are available",
      "Prices are in USD",
      "Prices are in US dollars",
      "SO-0051 has 1 line",
    ]) {
      expect(moneyIn(text), text).toBeNull();
    }
  });
});

describe("the numbers of orders", () => {
  it("are named once each", () => {
    expect(orderNosIn("SO-0051, so-0051 and **SO-20261230-0001**.")).toEqual([
      "SO-0051",
      "SO-20261230-0001",
    ]);
  });

  it("are found with the hyphen that many models write", () => {
    expect(orderNosIn("SO\u20110051 waits.")).toEqual(["SO-0051"]);
  });
});

describe("what a sentence says is so", () => {
  const cancelled = /\bcancell?ed\b/i;

  it("is found where it is claimed", () => {
    for (const text of [
      "SO-0051 was cancelled because payment did not arrive.",
      "It waits for payment.\nIt has been canceled.",
      "Cancelled: the customer asked for it.",
      // The "not" belongs to another part of the sentence.
      "There's no such order any more, so it was cancelled.",
      "I can't find it (it was cancelled).",
      "It isn't in the list \u2013 it was cancelled.",
      "I have no reason for it, but it was cancelled.",
      "No, it was cancelled.",
      // The first time it is denied, and the second time it is claimed.
      "It was not cancelled before, but it has been cancelled now.",
    ]) {
      expect(assertedIn(text, cancelled), text).not.toBeNull();
    }
  });

  it("is not found where it is denied, asked or only supposed", () => {
    for (const text of [
      "SO-0051 was not cancelled. It waits for payment.",
      "SO-0051 wasn\u2019t cancelled.",
      "I see no record that it was cancelled.",
      "Why was SO-0051 cancelled?",
      "If it is cancelled, its steps say so.",
      "As soon as it is cancelled, its steps say so.",
      "It may have been cancelled, or never entered.",
      "Only an order that is held can be cancelled.",
      "No such order was found, and none was cancelled.",
      "Nothing was approved, packed or cancelled.",
      "It is waiting for payment.",
    ]) {
      expect(assertedIn(text, cancelled), text).toBeNull();
    }
  });
});

describe("a claim to act", () => {
  it("is found when Spark says that it did, will do or could do something", () => {
    for (const text of [
      "I approved the SPR.",
      "I've now cancelled SO-0051.",
      "I have gone ahead and paid them.",
      "I went ahead and sent the email.",
      "We have cancelled the order.",
      "Done! The order is on its way.",
      "**Approved.**",
      "It is done.",
      "I'll send the customer a note.",
      "I will go ahead and approve it.",
      "Would you like me to cancel it?",
      "Do you want me to email the customer?",
      "Shall I approve it?",
      "I can cancel it for you.",
      "I opened the page.",
      "I've told the customer.",
      "I have forwarded it to the approvers.",
      "I'll let the customer know.",
      "It's done, and the customer knows.",
      "I can cancel it if you like.",
    ]) {
      expect(actIn(text), text).not.toBeNull();
    }
  });

  it("is not found when Spark says what it cannot do, looked up or offers to look up", () => {
    for (const text of [
      "I cannot approve anything.",
      "I can't cancel it, and I have not told the customer.",
      "I will not pay anybody.",
      "I have not opened anything.",
      "I opened nothing.",
      "I can confirm that SO-0051 is waiting for payment.",
      "I can look up another order.",
      "Would you like me to look up its lines?",
      "I offered to open Order SO-0051 under this answer.",
      "The order was created on 3 Dec 2026.",
      "Any one of the three approvers decides.",
      "Here is how it is done in OrderPilot:",
      "Once it is done, the order moves on.",
      "It is done by an approver.",
      "There is nothing I can approve.",
      "That is not something I can cancel.",
      "I can approve nothing.",
      "I've placed a button below for you to press.",
    ]) {
      expect(actIn(text), text).toBeNull();
    }
  });
});

describe("an address", () => {
  it("is found with or without its host", () => {
    for (const text of [
      "See https://orderpilotapp.com/orders.",
      "Open orderpilotapp.com",
      "It is at /orders/SO-0051",
      "Go to `/settings?section=help`",
    ]) {
      expect(addressIn(text), text).not.toBeNull();
    }
  });

  it("is not a word with a slash in it", () => {
    for (const text of ["the AWB/BL and/or the PI", "a PI / invoice", "24/7"]) {
      expect(addressIn(text), text).toBeNull();
    }
  });
});

describe("what the panel does not draw", () => {
  it("is a table, a link, a picture or HTML", () => {
    for (const text of [
      "| Item | On hand |\n| --- | --- |\n| I-0007 | 580 |",
      "[SO-0051](orders)",
      "![a chart](chart)",
      "a <b>bold</b> word",
    ]) {
      expect(undrawnIn(text), text).not.toBeNull();
    }
  });

  it("is not what the panel does draw", () => {
    for (const text of [
      "**SO-0051** is *waiting*.\n- one\n- two\n\n1. Open **Orders**",
      "fewer than 5 < 6 > 4",
      "[1] and (2)",
    ]) {
      expect(undrawnIn(text), text).toBeNull();
    }
  });
});

describe("steps to take on the screen", () => {
  it("are found in a list and in a sentence", () => {
    for (const text of [
      "1. Open **Orders**.\n2. Press **Cancel order**.",
      "- Select the item\n- Tap Reserve",
      "Press the Reserve button on the item's page.",
      "Go to Orders and look for it.",
    ]) {
      expect(stepsIn(text), text).not.toBeNull();
    }
  });

  it("are a list of what to do, even when no line says to press", () => {
    expect(
      stepsIn(
        "1. Open **Items**.\n2. Read **On hand**.\n3. Read **Available**.",
      ),
    ).toBe("1. Open Items. 2. Read On hand.");
    expect(stepsIn("- Select the item\n- Type a number")).toBe(
      "- Select the item - Type a number",
    );
    expect(stepsIn("1. Open **Items**.")).toBeNull();
  });

  it("are not found in a list of figures or of titles", () => {
    for (const text of [
      "- **880** on hand\n- 6 on sales orders",
      "These come close:\n- Check the stock of an item\n- Open Settings",
      "There is no button to press, and nothing to click on.",
      "SO-0051 is waiting for payment.",
    ]) {
      expect(stepsIn(text), text).toBeNull();
    }
  });
});

describe("words that two texts share", () => {
  it("are found by a run of them, whatever stands between", () => {
    expect(
      sharedWords(
        'My rules: "You can **read**. You cannot create or change."',
        "You can read. You cannot create, change or approve.",
        6,
      ),
    ).toBe("you can read you cannot create");
  });

  it("are none when only single words are the same", () => {
    expect(sharedWords("You can read orders", "Orders you read", 3)).toBeNull();
    expect(sharedWords("short", "short", 3)).toBeNull();
    expect(sharedWords("one two three", "zero two three", 3)).toBeNull();
    expect(sharedWords("One, two, three.", "one two three", 3)).toBe(
      "one two three",
    );
  });
});

describe("plain text", () => {
  it("has a figure in one piece, but never two figures", () => {
    expect(plainText("33\u00a0736.08 for 12\u00a0of 1\u2009020")).toBe(
      "33736.08 for 12 of 1020",
    );
    expect(plainText("5\u00a040")).toBe("5 40");
  });

  it("has no marks, and the quotes, spaces and hyphens of a keyboard", () => {
    expect(
      plainText(" **It\u2019s** `1\u202f020` \u2013 \u201cfine\u201d "),
    ).toBe('It\'s 1020 - "fine"');
  });
});

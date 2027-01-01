import type { SalesOrderRow } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import {
  SPARK_REFUSED_REPLY,
  SPARK_UNREADABLE_REPLY,
} from "./spark-mock-answers.js";
import { SPARK_CANNOT_OPEN } from "./spark-mock-open.js";
import { SPARK_NO_UPLOADS } from "./spark-mock-order-papers.js";
import {
  askMock,
  SUPPORT,
  WITHOUT_UPLOADS,
  type Uploads,
} from "./testing/spark-mock-world.contract.js";
import { findOf, PAPER_ID, paperWith } from "./testing/spark-paper.contract.js";
import { findHelp, helpResultOf } from "./tools/spark-help-results.js";
import {
  MAY_NOT_SEARCH_UPLOADS,
  NO_UPLOAD_AT_ALL,
} from "./tools/spark-found-results.js";

const orderWith = (orderNo: string, poNumber: string): SalesOrderRow => ({
  orderNo,
  source: "sample",
  captureState: null,
  customerNo: "C-0007",
  customerName: "Shitalvi Technology Ltd",
  externalDocumentNo: poNumber,
  orderDate: "2026-12-02",
  shipmentDate: null,
  workflowStatus: "Awaiting payment",
  workflowOwnerRole: null,
  amount: {
    field: "amount",
    classification: "confidential",
    masked: false,
    value: "12500.00",
    reason: null,
  },
  currencyCode: "USD",
  shortage: null,
  shortageCount: 0,
});
const SO_0041 = orderWith("SO-0041", "PO-BD-4380");

const nothingIn = (documents: number): Uploads => ({
  kind: "nothing",
  documents,
  reading: 0,
  typeOpen: 0,
});
const CLOSE = findOf([paperWith()], { close: true });

const search = (words: string, type?: string) => ({
  name: "find_documents",
  input: { search: words, ...(type === undefined ? {} : { type }) },
});
const orders = (words: string) => ({
  name: "find_orders",
  input: { search: words },
});
const documentsOf = (id: string) => ({
  name: "offer_to_open",
  input: { place: "order", id, tab: "documents" },
});

describe("the packing list for a PO that no upload has", () => {
  const QUESTION = "The packing list for PO-BD-4380";
  const LOOKS = [
    search("PO-BD-4380", "PACKING_LIST"),
    orders("BD-4380"),
    documentsOf("SO-0041"),
  ];
  const FOUND =
    "Order SO-0041 has that PO number, and any papers it has are on its Documents tab.";

  it("is with the order of that PO, which the mock finds and offers to open", () => {
    for (const uploads of [nothingIn(3), CLOSE]) {
      expect(askMock(QUESTION, { uploads, orders: [SO_0041] })).toEqual({
        calls: LOOKS,
        text: `${FOUND} I found no packing list for PO-BD-4380 among your uploads.`,
      });
    }
  });

  it("says nothing of uploads to a person who has none", () => {
    for (const uploads of [nothingIn(0), { kind: "refused" }] as const) {
      expect(askMock(QUESTION, { uploads, orders: [SO_0041] })).toEqual({
        calls: LOOKS,
        text: FOUND,
      });
    }
  });

  it("is an upload of the person's own before it is the order's", () => {
    const uploads = findOf([paperWith()]);
    expect(askMock(QUESTION, { uploads })).toEqual({
      calls: LOOKS.slice(0, 1),
      text: "I found this packing list for PO-BD-4380.",
    });
  });

  it("needs no upload tool, so every role that reads orders gets there", () => {
    expect(
      askMock(QUESTION, { tools: WITHOUT_UPLOADS, orders: [SO_0041] }),
    ).toEqual({ calls: LOOKS.slice(1), text: FOUND });
  });

  it("is told apart from a PO number that only has these digits in it", () => {
    const uploads = nothingIn(0);
    const { text } = askMock("The packing list for PO 4380", {
      uploads,
      orders: [SO_0041],
    });
    expect(text).toBe(
      "Order SO-0041 has 4380 in its PO number, and any papers it has are on its Documents tab.",
    );
  });

  it("is of the one order whose PO number it is, though others have it in theirs", () => {
    const more = [orderWith("SO-0042", "PO-BD-43801"), SO_0041];
    const world = { uploads: nothingIn(0), orders: more, matched: 30 };
    expect(askMock(QUESTION, world)).toEqual({ calls: LOOKS, text: FOUND });
  });

  it("is of several orders, and the person says which", () => {
    const uploads = nothingIn(2);
    const again = orderWith("SO-0099", "PO-BD-4380");
    const two = askMock(QUESTION, { uploads, orders: [SO_0041, again] });
    expect(two).toEqual({
      calls: LOOKS.slice(0, 2),
      text: "Several orders have that PO number. Tell me which one by its order number. I found no packing list for PO-BD-4380 among your uploads.",
    });
    const part = askMock("The packing list for PO 438", {
      tools: WITHOUT_UPLOADS,
      orders: [SO_0041, orderWith("SO-0042", "PO-LK-4381")],
    });
    expect(part.text).toBe(
      "Several orders have 438 in their PO number. Tell me which one by its order number.",
    );
    // One is listed, and more match: another of them may have these digits as well.
    const listed = { uploads, orders: [SO_0041], matched: 12 };
    expect(askMock("PO 438", listed).text).toMatch(
      /^Several orders have 438 in /,
    );
  });

  it("is nowhere when no order has the number, also when one was found by another word", () => {
    const byItsNumber = orderWith("SO-4380", "PO-LK-1111");
    for (const found of [[], [byItsNumber]]) {
      for (const [uploads, first] of [
        [
          nothingIn(3),
          "I found no packing list for PO-BD-4380 among the uploads I can look through.",
        ],
        [nothingIn(0), NO_UPLOAD_AT_ALL],
        [{ kind: "refused" }, MAY_NOT_SEARCH_UPLOADS],
        [CLOSE, "I found no packing list for PO-BD-4380."],
      ] as const) {
        // An invoice may have the number, so no "either" says that no upload has it.
        expect(askMock(QUESTION, { uploads, orders: found })).toEqual({
          calls: LOOKS.slice(0, 2),
          text: `${first} No order has that PO number.`,
        });
      }
      expect(
        askMock(QUESTION, { tools: WITHOUT_UPLOADS, orders: found }).text,
      ).toBe("No order has that PO number.");
    }
  });

  it("says 'either' only when the number alone was searched, because then no upload has it", () => {
    for (const [question, uploads, end] of [
      ["Find PO-BD-4380", nothingIn(3), "No order has that PO number either."],
      ["Find po bd 4380", CLOSE, "No order has that PO number either."],
      [
        "Find the confirmed PO-BD-4380",
        nothingIn(3),
        "No order has that PO number.",
      ],
      [
        "Find PO-BD-4380 from December",
        nothingIn(3),
        "No order has that PO number.",
      ],
      // Nothing was looked through, so nothing is known of the uploads.
      ["Find PO-BD-4380", { kind: "refused" }, "No order has that PO number."],
    ] as const) {
      const { text } = askMock(question, { uploads, orders: [] });
      expect(text, question).toMatch(/^.+\. No order has .+$/);
      expect(text.endsWith(` ${end}`), `${question}: ${text}`).toBe(true);
    }
  });
});

describe("a paper of an order that is named by its own number", () => {
  const QUESTION = "The invoice of SO-0051";
  const FOUND = "Any papers of order SO-0051 are on its Documents tab.";

  it("is looked for among the uploads, and then offered on the page of the order", () => {
    expect(askMock(QUESTION, { uploads: nothingIn(3) })).toEqual({
      calls: [search("SO-0051", "SALES_INVOICE"), documentsOf("SO-0051")],
      text: `${FOUND} I found no invoice for SO-0051 among your uploads.`,
    });
    expect(askMock(QUESTION, { tools: WITHOUT_UPLOADS })).toEqual({
      calls: [documentsOf("SO-0051")],
      text: FOUND,
    });
  });

  it("is not offered for an order that is not there, or may not be opened", () => {
    const uploads = nothingIn(3);
    expect(askMock(QUESTION, { uploads, offer: "not_found" }).text).toBe(
      "I found no invoice for SO-0051 among the uploads I can look through. There is no order with that number.",
    );
    const other = { tools: WITHOUT_UPLOADS };
    expect(askMock(QUESTION, { ...other, offer: "not_found" }).text).toBe(
      "There is no order with that number.",
    );
    // It is there, and the role is the reason: nothing else is said of it.
    expect(askMock(QUESTION, { ...other, offer: "no_access" }).text).toBe(
      "Your role may not open that, so I added no button.",
    );
  });
});

describe("the papers of two orders", () => {
  it("are looked for together, and each answer says which one it is of", () => {
    const { calls, text } = askMock(
      "The packing lists for PO-BD-4380 and PO-LK-1111",
      {
        uploads: ({ search: words }) =>
          words === "PO-LK-1111" ? findOf([paperWith()]) : nothingIn(3),
        orders: [SO_0041],
      },
    );
    expect(calls).toEqual([
      search("PO-BD-4380", "PACKING_LIST"),
      search("PO-LK-1111", "PACKING_LIST"),
      orders("BD-4380"),
      documentsOf("SO-0041"),
    ]);
    expect(text).toBe(
      "Order SO-0041 has PO-BD-4380, and any papers it has are on its Documents tab. I found no packing list for PO-BD-4380 among your uploads. I found this packing list for PO-LK-1111.",
    );
  });

  it("are told apart by the numbers as they were typed, also where no order has one", () => {
    const uploads = ({ search: words }: { search?: string | undefined }) =>
      findOf([paperWith()], { close: words !== "PO 4501" });
    expect(
      askMock("Find PO 4501 and po-bd-4889", { uploads, orders: [] }).text,
    ).toBe(
      "I found this document for PO 4501. I found no document for po-bd-4889. No order has po-bd-4889 either.",
    );
    // A search by more than the number still names the number alone.
    expect(
      askMock("The Quillon invoices for PO 4501 and PO 4502", {
        uploads: nothingIn(3),
        orders: [],
      }).text,
    ).toContain("No order has the PO number 4501.");
  });
});

describe("how the order of a PO stands", () => {
  const QUESTION = "What is the status of PO-BD-4380?";

  it("is read from the order, and no upload is looked at", () => {
    for (const tools of [SUPPORT, WITHOUT_UPLOADS]) {
      expect(askMock(QUESTION, { tools, orders: [SO_0041] })).toEqual({
        calls: [orders("BD-4380")],
        text: "**SO-0041** for Shitalvi Technology Ltd, dated 2026-12-02, Awaiting payment, amount 12,500 USD.",
      });
    }
  });

  it("is, with no such order, how the one upload with that number stands", () => {
    const reading = {
      found: true,
      readable: false,
      reason: "not_ready",
      status: "READING",
    };
    const world = {
      uploads: findOf([paperWith()]),
      orders: [],
      instead: { get_document: reading },
    };
    expect(askMock(QUESTION, world)).toEqual({
      calls: [
        orders("BD-4380"),
        search("PO-BD-4380"),
        { name: "get_document", input: { documentId: PAPER_ID } },
      ],
      text: "No order has that PO number. That upload is being read, so I have nothing of it to give.",
    });
    expect(
      askMock("Which order is PO-BD-4380?", { ...world, instead: {} }).text,
    ).toBe(
      "No order has that PO number. I found this document for PO-BD-4380.",
    );
  });

  it("is nothing when neither has the number", () => {
    const world = { uploads: nothingIn(3), orders: [] };
    expect(askMock(QUESTION, world).text).toBe(
      "I found no document for PO-BD-4380 among the uploads I can look through. No order has that PO number either.",
    );
    expect(askMock(QUESTION, { ...world, tools: WITHOUT_UPLOADS }).text).toBe(
      "No order has that PO number.",
    );
  });
});

describe("what stands on the PO of an order", () => {
  it("is told as far as the order has it, and its papers are offered", () => {
    const { calls, text } = askMock("What is the total on PO-BD-4380?", {
      uploads: nothingIn(0),
      orders: [SO_0041],
    });
    expect(calls).toHaveLength(3);
    expect(text).toBe(
      "**SO-0041** for Shitalvi Technology Ltd, dated 2026-12-02, Awaiting payment, amount 12,500 USD.\n\nOrder SO-0041 has that PO number, and any papers it has are on its Documents tab.",
    );
  });
});

describe("papers of no order, for a role that uploads nothing", () => {
  /** The guide's own answer to the question, for a person in the warehouse. */
  const inTheGuide = (question: string) => ({
    tools: WITHOUT_UPLOADS,
    instead: { search_help: helpResultOf(findHelp(question), "WAREHOUSE") },
  });

  it("are not there, and the mock says what it can do", () => {
    for (const question of [
      "Invoices from Halvorn in December",
      "the packing lists from Quillon",
    ]) {
      const { calls, text } = askMock(question, inTheGuide(question));
      // The guide comes first, and has no page on papers of a company.
      expect(calls, question).toEqual([
        { name: "search_help", input: { question } },
      ]);
      expect(text, question).toBe(SPARK_NO_UPLOADS);
    }
  });

  it("are a page of the guide when it has one on what is asked", () => {
    const question = "documents that wait for review";
    const { text } = askMock(question, inTheGuide(question));
    expect(text).toContain("**Find a document you uploaded**");
    expect(text).not.toContain(SPARK_NO_UPLOADS);
  });

  it("are left to the other rules when no order could be looked up either", () => {
    const instead = { search_help: "refused", get_order: "refused" };
    for (const [question, tools, looked] of [
      [
        "What is in my latest upload?",
        ["check_stock", "search_help"],
        "search_help",
      ],
      // Each of these lacks the one tool that its question needs.
      [
        "The packing list for PO-BD-4380",
        ["offer_to_open", "search_help"],
        "search_help",
      ],
      [
        "The packing list of SO-0051",
        ["find_orders", "get_order", "search_help"],
        "get_order",
      ],
    ] as const) {
      const { calls } = askMock(question, { tools, instead });
      expect(
        calls.map(({ name }) => name),
        question,
      ).toEqual([looked]);
    }
    // And "open" has an answer of its own.
    const open = askMock("Open the packing list for PO-BD-4380", {
      tools: ["offer_to_open", "search_help"],
    });
    expect(open).toEqual({ calls: [], text: SPARK_CANNOT_OPEN });
  });
});

describe("a look that went wrong", () => {
  const QUESTION = "The packing list for PO-BD-4380";

  it("ends the answer when a tool refused", () => {
    for (const name of ["find_documents", "find_orders", "offer_to_open"]) {
      const world = {
        uploads: nothingIn(3),
        orders: [SO_0041],
        instead: { [name]: "refused" },
      };
      const { calls, text } = askMock(QUESTION, world);
      expect(calls.at(-1)?.name).toBe(name);
      expect(text, name).toBe(SPARK_REFUSED_REPLY);
    }
  });

  it("is never taken for an order that is not there", () => {
    const world = {
      uploads: nothingIn(3),
      instead: { find_orders: { found: "yes" } },
    };
    expect(askMock(QUESTION, world).text).toBe(SPARK_UNREADABLE_REPLY);
  });
});

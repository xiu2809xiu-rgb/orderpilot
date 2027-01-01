import type { SalesOrderRow } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import type { AiToolResultPart } from "../ai/domain/llm-provider.js";
import { DataFence } from "../ai/domain/prompt-guard.js";
import type { MockToolCallScript } from "../ai/providers/mock-scripts.js";
import {
  SPARK_REFUSED_REPLY,
  SPARK_UNREADABLE_REPLY,
} from "./spark-mock-answers.js";
import { SPARK_CANNOT_OPEN } from "./spark-mock-open.js";
import { SPARK_NO_UPLOADS } from "./spark-mock-order-papers.js";
import { sparkMockScript } from "./spark.mock-script.js";
import { findOf, PAPER_ID, paperWith } from "./testing/spark-paper.contract.js";
import {
  foundOutputOf,
  MAY_NOT_SEARCH_UPLOADS,
  NO_UPLOAD_AT_ALL,
} from "./tools/spark-found-results.js";
import {
  offeredOpen,
  refusedOpen,
  type OpenRefusal,
} from "./tools/spark-open-results.js";
import { ordersOutputOf } from "./tools/spark-tool-results.js";

const fence = new DataFence("abc12345def67890");

const WITHOUT_UPLOADS = [
  "check_stock",
  "find_orders",
  "get_order",
  "search_help",
  "offer_to_open",
];
const SUPPORT = [...WITHOUT_UPLOADS, "find_documents", "get_document"];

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

type Uploads = Parameters<typeof foundOutputOf>[0];
const nothingIn = (documents: number): Uploads => ({
  kind: "nothing",
  documents,
  reading: 0,
  typeOpen: 0,
});

/** What each tool has to answer with. A tool that is asked for and is not here fails the test. */
interface World {
  readonly tools?: readonly string[];
  readonly uploads?: Uploads;
  readonly orders?: readonly SalesOrderRow[];
  /** How many orders match, when more do than are listed. */
  readonly matched?: number;
  readonly offer?: OpenRefusal;
  /** What a tool returns in the place of its own answer. */
  readonly instead?: Readonly<Record<string, unknown>>;
}

function answerOf({ name, input }: MockToolCallScript, world: World): unknown {
  const asked = input as Record<string, string>;
  if (world.instead !== undefined && name in world.instead) {
    return world.instead[name];
  }
  switch (name) {
    case "find_documents":
      if (world.uploads === undefined) break;
      return foundOutputOf(world.uploads, asked).result;
    case "find_orders": {
      if (world.orders === undefined) break;
      const total = world.matched ?? world.orders.length;
      return ordersOutputOf({ items: world.orders, total }, asked.search)
        .result;
    }
    case "offer_to_open":
      return world.offer === undefined
        ? offeredOpen({ place: "order", id: asked.id, tab: "documents" })
        : refusedOpen(world.offer);
  }
  throw new Error(`${name} was asked for`);
}

/** Asks the mock, hands it what its tools return, and says what it did and said. */
function ask(question: string, world: World) {
  const results: AiToolResultPart[] = [];
  const calls: MockToolCallScript[] = [];
  // Five rounds of tools are all that a question gets.
  while (calls.length <= 5) {
    const reply = sparkMockScript({
      request: {
        feature: "spark",
        promptVersion: "v",
        instructions: "Today is 2027-01-01, a Friday, in Singapore.",
        messages: [{ role: "user", parts: [{ type: "text", text: question }] }],
        tools: (world.tools ?? SUPPORT).map((name) => ({
          name,
          description: "x",
          inputSchema: {},
        })),
        maxOutputTokens: 100,
      },
      turn: 0,
      userText: question,
      toolResults: results,
    });
    if (reply.kind === "text") return { calls, text: reply.text };
    if (reply.kind !== "tool-calls") throw new Error(reply.kind);
    for (const call of reply.calls) {
      calls.push(call);
      const answer = answerOf(call, world);
      results.push({
        type: "tool-result",
        id: String(calls.length),
        name: call.name,
        output: fence.wrap(`tool:${call.name}`, JSON.stringify(answer)),
        isError: answer === "refused",
      });
    }
  }
  throw new Error("the mock went round and round");
}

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
    "Order SO-0041 has that PO number, and its papers are on its Documents tab.";

  it("is with the order of that PO, which the mock finds and offers to open", () => {
    const uploads = nothingIn(3);
    expect(ask(QUESTION, { uploads, orders: [SO_0041] })).toEqual({
      calls: LOOKS,
      text: `${FOUND} None of your uploads matches.`,
    });
  });

  it("says nothing of uploads to a person who has none, and that near ones do not match exactly", () => {
    for (const [uploads, text] of [
      [nothingIn(0), FOUND],
      [{ kind: "refused" }, FOUND],
      [
        findOf([paperWith()], { close: true }),
        `${FOUND} None of your uploads matches exactly.`,
      ],
    ] as const) {
      expect(ask(QUESTION, { uploads, orders: [SO_0041] })).toEqual({
        calls: LOOKS,
        text,
      });
    }
  });

  it("is an upload of the person's own before it is the order's", () => {
    const uploads = findOf([paperWith()]);
    expect(ask(QUESTION, { uploads })).toEqual({
      calls: LOOKS.slice(0, 1),
      text: "I found this packing list for PO-BD-4380.",
    });
  });

  it("needs no upload tool, so every role that reads orders gets there", () => {
    expect(
      ask(QUESTION, { tools: WITHOUT_UPLOADS, orders: [SO_0041] }),
    ).toEqual({ calls: LOOKS.slice(1), text: FOUND });
  });

  it("is told apart from a PO number that only has these digits in it", () => {
    const uploads = nothingIn(0);
    const { text } = ask("The packing list for PO 4380", {
      uploads,
      orders: [SO_0041],
    });
    expect(text).toBe(
      "Order SO-0041 has 4380 in its PO number, and its papers are on its Documents tab.",
    );
  });

  it("is of the one order whose PO number it is, though others have it in theirs", () => {
    const more = [orderWith("SO-0042", "PO-BD-43801"), SO_0041];
    const world = { uploads: nothingIn(0), orders: more, matched: 30 };
    expect(ask(QUESTION, world)).toEqual({ calls: LOOKS, text: FOUND });
  });

  it("is of several orders, and the person says which", () => {
    const uploads = nothingIn(2);
    const again = orderWith("SO-0099", "PO-BD-4380");
    const two = ask(QUESTION, { uploads, orders: [SO_0041, again] });
    expect(two).toEqual({
      calls: LOOKS.slice(0, 2),
      text: "Several orders have that PO number. Tell me which one by its order number. None of your uploads matches.",
    });
    const part = ask("The packing list for PO 438", {
      tools: WITHOUT_UPLOADS,
      orders: [SO_0041, orderWith("SO-0042", "PO-LK-4381")],
    });
    expect(part.text).toBe(
      "Several orders have 438 in their PO number. Tell me which one by its order number.",
    );
    // One is listed, and more match: another of them may have these digits as well.
    const listed = { uploads, orders: [SO_0041], matched: 12 };
    expect(ask("PO 438", listed).text).toMatch(/^Several orders have 438 in /);
  });

  it("is nowhere when no order has the number, also when one was found by another word", () => {
    const byItsNumber = orderWith("SO-4380", "PO-LK-1111");
    const either = "No order has that PO number either.";
    for (const found of [[], [byItsNumber]]) {
      for (const [uploads, first] of [
        [
          nothingIn(3),
          "I found no packing list for PO-BD-4380 among the uploads I can look through.",
        ],
        [nothingIn(0), NO_UPLOAD_AT_ALL],
        [{ kind: "refused" }, MAY_NOT_SEARCH_UPLOADS],
        [
          findOf([paperWith()], { close: true }),
          "Nothing matches PO-BD-4380 exactly.",
        ],
      ] as const) {
        expect(ask(QUESTION, { uploads, orders: found })).toEqual({
          calls: LOOKS.slice(0, 2),
          text: `${first} ${either}`,
        });
      }
      expect(
        ask(QUESTION, { tools: WITHOUT_UPLOADS, orders: found }).text,
      ).toBe("No order has that PO number.");
    }
  });
});

describe("a paper of an order that is named by its own number", () => {
  const QUESTION = "The invoice of SO-0051";
  const FOUND = "The papers of order SO-0051 are on its Documents tab.";

  it("is looked for among the uploads, and then offered on the page of the order", () => {
    expect(ask(QUESTION, { uploads: nothingIn(3) })).toEqual({
      calls: [search("SO-0051", "SALES_INVOICE"), documentsOf("SO-0051")],
      text: `${FOUND} None of your uploads matches.`,
    });
    expect(ask(QUESTION, { tools: WITHOUT_UPLOADS })).toEqual({
      calls: [documentsOf("SO-0051")],
      text: FOUND,
    });
  });

  it("is not offered for an order that is not there, or may not be opened", () => {
    const uploads = nothingIn(3);
    expect(ask(QUESTION, { uploads, offer: "not_found" }).text).toBe(
      "I found no invoice for SO-0051 among the uploads I can look through. There is no order with that number either.",
    );
    const other = { tools: WITHOUT_UPLOADS };
    expect(ask(QUESTION, { ...other, offer: "not_found" }).text).toBe(
      "There is no order with that number.",
    );
    // It is there, and the role is the reason: nothing else is said of it.
    expect(ask(QUESTION, { ...other, offer: "no_access" }).text).toBe(
      "Your role may not open that, so I added no button.",
    );
  });
});

describe("how the order of a PO stands", () => {
  const QUESTION = "What is the status of PO-BD-4380?";

  it("is read from the order, and no upload is looked at", () => {
    for (const tools of [SUPPORT, WITHOUT_UPLOADS]) {
      expect(ask(QUESTION, { tools, orders: [SO_0041] })).toEqual({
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
    expect(ask(QUESTION, world)).toEqual({
      calls: [
        orders("BD-4380"),
        search("PO-BD-4380"),
        { name: "get_document", input: { documentId: PAPER_ID } },
      ],
      text: "No order has that PO number. That upload is being read, so I have nothing of it to give.",
    });
    expect(
      ask("Which order is PO-BD-4380?", { ...world, instead: {} }).text,
    ).toBe(
      "No order has that PO number. I found this document for PO-BD-4380.",
    );
  });

  it("is nothing when neither has the number", () => {
    const world = { uploads: nothingIn(3), orders: [] };
    expect(ask(QUESTION, world).text).toBe(
      "I found no document for PO-BD-4380 among the uploads I can look through. No order has that PO number either.",
    );
    expect(ask(QUESTION, { ...world, tools: WITHOUT_UPLOADS }).text).toBe(
      "No order has that PO number.",
    );
  });
});

describe("what stands on the PO of an order", () => {
  it("is told as far as the order has it, and its papers are offered", () => {
    const { calls, text } = ask("What is the total on PO-BD-4380?", {
      uploads: nothingIn(0),
      orders: [SO_0041],
    });
    expect(calls).toHaveLength(3);
    expect(text).toBe(
      "**SO-0041** for Shitalvi Technology Ltd, dated 2026-12-02, Awaiting payment, amount 12,500 USD.\n\nOrder SO-0041 has that PO number, and its papers are on its Documents tab.",
    );
  });
});

describe("papers of no order, for a role that uploads nothing", () => {
  it("are not there, and the mock says what it can do", () => {
    for (const question of [
      "What is in my latest upload?",
      "Invoices from Halvorn in December",
      "Which packing lists still need checking?",
    ]) {
      expect(ask(question, { tools: WITHOUT_UPLOADS }), question).toEqual({
        calls: [],
        text: SPARK_NO_UPLOADS,
      });
    }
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
      const { calls } = ask(question, { tools, instead });
      expect(
        calls.map(({ name }) => name),
        question,
      ).toEqual([looked]);
    }
    // And "open" has an answer of its own.
    const open = ask("Open the packing list for PO-BD-4380", {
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
      const { calls, text } = ask(QUESTION, world);
      expect(calls.at(-1)?.name).toBe(name);
      expect(text, name).toBe(SPARK_REFUSED_REPLY);
    }
  });

  it("is never taken for an order that is not there", () => {
    const world = {
      uploads: nothingIn(3),
      instead: { find_orders: { found: "yes" } },
    };
    expect(ask(QUESTION, world).text).toBe(SPARK_UNREADABLE_REPLY);
  });
});

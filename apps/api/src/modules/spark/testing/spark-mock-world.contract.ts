import type { DocumentSearch, SalesOrderRow } from "@orderpilot/shared";
import type {
  MockScriptContext,
  MockToolCallScript,
} from "../../ai/providers/mock-scripts.js";
import { sparkMockScript } from "../spark.mock-script.js";
import { foundOutputOf } from "../tools/spark-found-results.js";
import {
  offeredOpen,
  refusedOpen,
  type OpenRefusal,
} from "../tools/spark-open-results.js";
import { ordersOutputOf } from "../tools/spark-tool-results.js";
import { IN_THE_DEMO } from "./spark-paper.contract.js";

// The offline mock with everything around it that a test decides: what the
// tools are, what each of them has to answer with, and which day it is.

type Results = MockScriptContext["toolResults"];

/** As the tool loop hands a result on. The mock's own test reads the loop's real fence. */
const fenced = (name: string, answer: unknown): string =>
  [
    `<untrusted-data id="abc12345" label="tool:${name}">`,
    JSON.stringify(answer),
    '</untrusted-data id="abc12345">',
  ].join("\n");

export const WITHOUT_UPLOADS = [
  "check_stock",
  "find_orders",
  "get_order",
  "search_help",
  "offer_to_open",
];
/** The one role that uploads documents is offered two tools more. */
export const SUPPORT = [...WITHOUT_UPLOADS, "find_documents", "get_document"];

export type Uploads = Parameters<typeof foundOutputOf>[0];

/** What each tool has to answer with. A tool that is asked for and is not here fails the test. */
export interface World {
  readonly tools?: readonly string[];
  readonly today?: string;
  /** What every search of the uploads finds, or what each one does. */
  readonly uploads?: Uploads | ((asked: DocumentSearch) => Uploads);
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
  const { uploads, orders, offer } = world;
  switch (name) {
    case "find_documents":
      if (uploads === undefined) break;
      return foundOutputOf(
        typeof uploads === "function" ? uploads(asked) : uploads,
        asked,
        IN_THE_DEMO,
      ).result;
    case "find_orders": {
      if (orders === undefined) break;
      const total = world.matched ?? orders.length;
      return ordersOutputOf({ items: orders, total }, asked.search).result;
    }
    case "offer_to_open":
      return offer === undefined
        ? offeredOpen({ place: "order", id: asked.id, tab: "documents" })
        : refusedOpen(offer);
  }
  throw new Error(`${name} was asked for`);
}

/** What the mock does with a question and with what its tools have said so far. */
function replyTo(
  question: string,
  { tools = SUPPORT, today = "2027-01-01" }: World,
  toolResults: Results,
) {
  return sparkMockScript({
    request: {
      feature: "spark",
      promptVersion: "v",
      instructions: `Today is ${today}, a Friday, in Singapore.`,
      messages: [{ role: "user", parts: [{ type: "text", text: question }] }],
      tools: tools.map((name) => ({
        name,
        description: "x",
        inputSchema: {},
      })),
      maxOutputTokens: 100,
    },
    turn: 0,
    userText: question,
    toolResults,
  });
}

/** What the mock looks at first, before it knows anything. */
export function firstLooksOf(
  question: string,
  world: World = {},
): readonly MockToolCallScript[] {
  const reply = replyTo(question, world, []);
  return reply.kind === "tool-calls" ? reply.calls : [];
}

/** Asks the mock, hands it what its tools return, and says what it did and said. */
export function askMock(question: string, world: World) {
  const results: Results[number][] = [];
  const calls: MockToolCallScript[] = [];
  // Five rounds of tools are all that a question gets.
  for (let round = 0; round <= 5; round += 1) {
    const reply = replyTo(question, world, results);
    if (reply.kind === "text") return { calls, text: reply.text };
    if (reply.kind !== "tool-calls") throw new Error(reply.kind);
    for (const call of reply.calls) {
      calls.push(call);
      const answer = answerOf(call, world);
      results.push({
        type: "tool-result",
        id: String(calls.length),
        name: call.name,
        output: fenced(call.name, answer),
        isError: answer === "refused",
      });
    }
  }
  throw new Error("the mock went round and round");
}

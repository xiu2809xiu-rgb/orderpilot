import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import {
  MockScriptRegistry,
  mockText,
  mockToolCalls,
  type MockScript,
  type MockScriptContext,
  type MockToolCallScript,
} from "../ai/providers/mock-scripts.js";
import { SPARK_FEATURE } from "./domain/spark-instructions.js";
import {
  SPARK_CANNOT_REPLY,
  SPARK_CANNOT_REPLY_WITH_UPLOADS,
  cannotReply,
  documentSentenceOf,
  documentsSentenceOf,
  firstReadableDocumentId,
  SPARK_REFUSED_REPLY,
  SPARK_UNREADABLE_REPLY,
  ordersSentenceOf,
  orderSentenceOf,
  stockSentenceOf,
  unfenced,
} from "./spark-mock-answers.js";
import { helpSentenceOf } from "./spark-mock-help.js";
import {
  SPARK_CANNOT_OPEN,
  SPARK_CANNOT_OPEN_WITH_UPLOADS,
  firstListedDocumentId,
  openSentenceOf,
  openTargetOf,
  type OpenTarget,
} from "./spark-mock-open.js";
import { askedOfAnItem, asksToAct, callFor } from "./spark-mock-questions.js";
import { CHECK_STOCK } from "./tools/check-stock.tool.js";
import { FIND_DOCUMENTS } from "./tools/find-documents.tool.js";
import { FIND_ORDERS } from "./tools/find-orders.tool.js";
import { GET_DOCUMENT } from "./tools/get-document.tool.js";
import { GET_ORDER } from "./tools/get-order.tool.js";
import { OFFER_TO_OPEN } from "./tools/offer-to-open.tool.js";
import { SEARCH_HELP } from "./tools/search-help.tool.js";

export { SPARK_CANNOT_REPLY, SPARK_CANNOT_REPLY_WITH_UPLOADS };

/** A tool result as the mock is given it, named from the mock's own types. */
type AiToolResultPart = MockScriptContext["toolResults"][number];

/**
 * The last thing the person said. The script reads this and not `userText`,
 * which joins every user message of the conversation, and not `turn`, which
 * counts earlier answers and so is not zero for a second question. A fresh
 * step is told apart from a step after a tool by the number of tool results.
 */
function lastQuestionOf(context: MockScriptContext): string {
  for (const message of [...context.request.messages].reverse()) {
    if (message.role !== "user") continue;
    return message.parts
      .flatMap((part) => (part.type === "text" ? [part.text] : []))
      .join("\n");
  }
  return "";
}

/**
 * The call for "open ...". A person without the upload tools who asks for their
 * latest upload still asks for it, so the tool refuses and says why.
 */
function openCallFor(
  target: Exclude<OpenTarget, { kind: "unknown" }>,
  offered: ReadonlySet<string>,
): MockToolCallScript {
  if (target.kind === "place") {
    return { name: OFFER_TO_OPEN, input: { ...target.input } };
  }
  return offered.has(FIND_DOCUMENTS)
    ? { name: FIND_DOCUMENTS, input: {} }
    : { name: OFFER_TO_OPEN, input: { place: "document" } };
}

/** The sentence for what a tool returned. Anything but our own tools reads as nothing. */
function sentenceFor(
  result: AiToolResultPart,
  question: string,
  offered: ReadonlySet<string>,
): string {
  if (result.isError) return SPARK_REFUSED_REPLY;
  const data = unfenced(result.output);
  switch (result.name) {
    case CHECK_STOCK:
      return stockSentenceOf(data, askedOfAnItem(question));
    case FIND_ORDERS:
      return ordersSentenceOf(data);
    case GET_ORDER:
      return orderSentenceOf(data);
    case FIND_DOCUMENTS:
      return documentsSentenceOf(data);
    case GET_DOCUMENT:
      return documentSentenceOf(data);
    case SEARCH_HELP:
      return helpSentenceOf(data, {
        toAct: asksToAct(question),
        uploads: offered.has(FIND_DOCUMENTS),
      });
    case OFFER_TO_OPEN:
      return openSentenceOf(data);
    default:
      return SPARK_UNREADABLE_REPLY;
  }
}

/**
 * Spark's script for the offline mock. A plain function of the request, as
 * every script is, so the same question gives the same answer. It asks for a
 * tool when the question is one of the few it knows and looks any other one up
 * in the help guide, then says what the tool returned. It never lets a missing
 * script or an unknown question surface as an error.
 */
export const sparkMockScript: MockScript = (context) => {
  const question = lastQuestionOf(context);
  const offered = new Set(context.request.tools.map((tool) => tool.name));
  const opening = offered.has(OFFER_TO_OPEN) ? openTargetOf(question) : null;
  const last = context.toolResults.at(-1);
  if (last !== undefined) {
    if (last.name === FIND_DOCUMENTS && !last.isError) {
      const list = unfenced(last.output);
      // Asked to open the latest upload: offer the newest the list names.
      if (opening?.kind === "latest-upload") {
        const id = firstListedDocumentId(list);
        if (id !== null) {
          return mockToolCalls([
            { name: OFFER_TO_OPEN, input: { place: "document", id } },
          ]);
        }
      } else {
        // A list is followed by a read of the first one it says is readable, as a model would.
        const id = firstReadableDocumentId(list);
        if (id !== null) {
          return mockToolCalls([
            { name: GET_DOCUMENT, input: { documentId: id } },
          ]);
        }
      }
    }
    return mockText(sentenceFor(last, question, offered));
  }
  if (opening?.kind === "unknown") {
    return mockText(
      offered.has(FIND_DOCUMENTS)
        ? SPARK_CANNOT_OPEN_WITH_UPLOADS
        : SPARK_CANNOT_OPEN,
    );
  }
  const call =
    opening === null
      ? callFor(question, offered)
      : openCallFor(opening, offered);
  if (call !== null) return mockToolCalls([call]);
  return mockText(cannotReply(offered.has(FIND_DOCUMENTS)));
};

/** Registers the script once, when the API starts, in the registry the mock provider reads. */
@Injectable()
export class SparkMockScripts implements OnModuleInit {
  constructor(
    @Inject(MockScriptRegistry) private readonly registry: MockScriptRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register(SPARK_FEATURE, sparkMockScript);
  }
}

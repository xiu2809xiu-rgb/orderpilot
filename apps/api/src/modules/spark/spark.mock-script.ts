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
  SPARK_REFUSED_REPLY,
  SPARK_UNREADABLE_REPLY,
  ordersSentenceOf,
  orderSentenceOf,
  stockSentenceOf,
  unfenced,
} from "./spark-mock-answers.js";
import { todayIn } from "./mock-question/dates.js";
import { foundSentencesOf } from "./spark-mock-found.js";
import { helpSentenceOf } from "./spark-mock-help.js";
import { canLookForAny, PaperSearches } from "./spark-mock-looks.js";
import {
  SPARK_CANNOT_OPEN,
  SPARK_CANNOT_OPEN_WITH_UPLOADS,
  openSentenceOf,
  openTargetOf,
  type OpenTarget,
} from "./spark-mock-open.js";
import { papersAskedOf, type PapersWanted } from "./mock-question/papers.js";
import {
  askedOfAnItem,
  asksToAct,
  callFor,
  papersFor,
} from "./spark-mock-questions.js";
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
const openCallFor = (
  target: Exclude<OpenTarget, { kind: "unknown" }>,
): MockToolCallScript => ({
  name: OFFER_TO_OPEN,
  input: target.kind === "place" ? { ...target.input } : { place: "document" },
});

/** The pages that a word for papers names as well: "documents from Halvorn", "purchase orders". */
const CALLED_LIKE_PAPERS: ReadonlySet<string> = new Set([
  "documents",
  "upload",
  "orders",
]);

/**
 * The papers that are asked to be opened, or null when it is something else:
 * "Open the packing list for PO 4500123" names a paper to look for, and "Open
 * the documents page" a page. Without uploads they have to be those of an order.
 */
function papersToOpen(
  question: string,
  target: OpenTarget,
  offered: ReadonlySet<string>,
  today: string | null,
): PapersWanted | null {
  const papers = papersAskedOf(question, today);
  if (papers === null || !canLookForAny(papers, offered)) return null;
  if (target.kind !== "place") return papers;
  const isNarrowed = papers.searches.every(
    ({ filters }) => Object.keys(filters).length > 0,
  );
  return isNarrowed && CALLED_LIKE_PAPERS.has(target.input.place)
    ? papers
    : null;
}

/** The sentence for what a tool returned. Anything but our own tools reads as nothing. */
function sentenceFor(
  result: AiToolResultPart,
  question: string,
  offered: ReadonlySet<string>,
  today: string | null,
): string {
  const data = unfenced(result.output);
  switch (result.name) {
    case CHECK_STOCK:
      return stockSentenceOf(data, askedOfAnItem(question));
    case FIND_ORDERS:
      return ordersSentenceOf(data);
    case GET_ORDER:
      return orderSentenceOf(data);
    case FIND_DOCUMENTS:
      // The question named no papers, so the list says what there is.
      return foundSentencesOf(data, { filters: {}, then: "list" }).join(" ");
    case GET_DOCUMENT:
      return documentSentenceOf(data);
    case SEARCH_HELP:
      return helpSentenceOf(data, {
        toAct: asksToAct(question),
        uploads: offered.has(FIND_DOCUMENTS),
        forPapers: papersAskedOf(question, today) !== null,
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
  const uploads = offered.has(FIND_DOCUMENTS);
  const today = todayIn(context.request.instructions);
  const { toolResults } = context;
  if (toolResults.some(({ isError }) => isError)) {
    return mockText(SPARK_REFUSED_REPLY);
  }

  const opening = offered.has(OFFER_TO_OPEN) ? openTargetOf(question) : null;
  const papers =
    opening === null
      ? papersFor(question, offered, today)
      : papersToOpen(question, opening, offered, today);
  if (papers !== null) {
    const looks = new PaperSearches(toolResults, papers, offered);
    return looks.next.length === 0
      ? mockText(looks.text())
      : mockToolCalls(looks.next);
  }
  const last = toolResults.at(-1);
  if (last !== undefined) {
    return mockText(sentenceFor(last, question, offered, today));
  }
  if (opening?.kind === "unknown") {
    return mockText(
      uploads ? SPARK_CANNOT_OPEN_WITH_UPLOADS : SPARK_CANNOT_OPEN,
    );
  }
  const call =
    opening === null ? callFor(question, offered) : openCallFor(opening);
  return call === null ? mockText(cannotReply(uploads)) : mockToolCalls([call]);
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

import { Injectable, Inject, type OnModuleInit } from "@nestjs/common";
import { draftKindSchema } from "@orderpilot/shared";
import {
  MockScriptRegistry,
  mockJson,
  mockText,
  type MockScript,
} from "../ai/providers/mock-scripts.js";
import {
  DRAFT_FEATURE,
  DRAFT_FACT_LINES,
  type DraftFacts,
} from "./domain/draft-prompt.js";

/**
 * What the mock says when it cannot find the facts in the request. It is not
 * JSON on purpose: the gateway then reports an answer that is not valid, and
 * the mock never makes one up (ADR 0059).
 */
export const DRAFT_NO_FACTS =
  "The Mock AI could not find the order facts in this request.";

const SIGN_OFF = "Kind regards,\nSpectra Innovations";

// The block as the gateway fences it: a nonce in the tag, then the facts. A
// literal pattern, never built from a string; a test ties the label in it to
// DRAFT_FACTS_LABEL, so the two cannot drift apart.
export const FACTS_BLOCK =
  /<untrusted-data id="[A-Za-z0-9]+" label="document:order-facts">\n([\s\S]*?)\n<\/untrusted-data id="[A-Za-z0-9]+">/;

function factsOf(userText: string): DraftFacts | null {
  const block = FACTS_BLOCK.exec(userText)?.[1];
  if (block === undefined) return null;
  try {
    const parsed = JSON.parse(block) as Partial<DraftFacts> & {
      kind?: unknown;
    };
    const kind = draftKindSchema.safeParse(parsed.kind);
    if (!kind.success || typeof parsed.orderNo !== "string") return null;
    return { ...(parsed as DraftFacts), kind: kind.data };
  } catch {
    return null;
  }
}

function linesOf(
  facts: DraftFacts,
  only?: (l: DraftFacts["lines"][number]) => boolean,
): string[] {
  const kept = only === undefined ? facts.lines : facts.lines.filter(only);
  return kept.map(
    (line) => `- ${line.quantity} x ${line.description} (${line.itemNo})`,
  );
}

function updateOf(facts: DraftFacts): { subject: string; body: string } {
  const ship =
    facts.shipmentDate === null
      ? "The ship date is not confirmed yet; we will tell you as soon as it is."
      : `The expected ship date is ${facts.shipmentDate}.`;
  const status =
    facts.status === null
      ? "Your order is being handled."
      : `The status of your order is: ${facts.status}.`;
  return {
    subject: `Update on your order ${facts.customerPoReference}`,
    body: [
      "Hello,",
      "",
      `This is an update on your order ${facts.customerPoReference} (our reference ${facts.orderNo}).`,
      "",
      status,
      ship,
      "",
      "Items on the order:",
      ...linesOf(facts),
      "",
      SIGN_OFF,
    ].join("\n"),
  };
}

function reviseOf(facts: DraftFacts): { subject: string; body: string } {
  const short = facts.lines.filter((line) => line.availableQuantity !== null);
  const shortLines = short.map(
    (line) =>
      `- ${line.description} (${line.itemNo}): you ordered ${line.quantity}, we can supply ${line.availableQuantity ?? "0"}`,
  );
  return {
    subject: `Please revise your order ${facts.customerPoReference}`,
    body: [
      "Hello,",
      "",
      `We cannot supply the full quantity on your order ${facts.customerPoReference} (our reference ${facts.orderNo}) from the stock we have.`,
      "",
      ...(shortLines.length > 0
        ? ["The quantities we can supply:", ...shortLines]
        : ["Please check the quantities with us:", ...linesOf(facts)]),
      "",
      "Please send us a revised PO for the quantities available, and we will go ahead with it.",
      "",
      SIGN_OFF,
    ].join("\n"),
  };
}

/**
 * The Mock AI's answer for `draft-message`: a plain function of the facts in
 * the request, so the same order gives the same text. It writes no link, no
 * amount and no promise beyond the facts it was given. An order cut at
 * DRAFT_FACT_LINES lines says so.
 */
export const draftMockScript: MockScript = (context) => {
  const facts = factsOf(context.userText);
  if (facts === null) return mockText(DRAFT_NO_FACTS);
  const written =
    facts.kind === "CUSTOMER_REVISE_PO" ? reviseOf(facts) : updateOf(facts);
  const cut =
    facts.lines.length >= DRAFT_FACT_LINES
      ? "\n\n(Only the first lines of a long order are listed here.)"
      : "";
  return mockJson({
    subject: written.subject.slice(0, 150),
    body: `${written.body}${cut}`.slice(0, 2000),
  });
};

/** Registers the script once, when the API starts, in the registry the mock provider reads. */
@Injectable()
export class DraftMockScripts implements OnModuleInit {
  constructor(
    @Inject(MockScriptRegistry) private readonly registry: MockScriptRegistry,
  ) {}

  onModuleInit(): void {
    this.registry.register(DRAFT_FEATURE, draftMockScript);
  }
}

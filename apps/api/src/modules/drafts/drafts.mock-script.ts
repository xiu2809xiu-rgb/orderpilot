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
  type RevisionFacts,
  type UpdateFacts,
} from "./domain/draft-prompt.js";
import { SIGN_OFF } from "./domain/letter.js";
import { revisionBodyOf } from "./domain/revision-request.js";

/**
 * What the mock says when it cannot find the facts in the request. It is not
 * JSON on purpose: the gateway then reports an answer that is not valid, and
 * the mock never makes one up (ADR 0059).
 */
export const DRAFT_NO_FACTS =
  "The Mock AI could not find the order facts in this request.";

// The block as the gateway fences it: a nonce in the tag, then the facts. A
// literal pattern, never built from a string; a test ties the label in it to
// DRAFT_FACTS_LABEL, so the two cannot drift apart.
export const FACTS_BLOCK =
  /<untrusted-data id="[A-Za-z0-9]+" label="document:order-facts">\n([\s\S]*?)\n<\/untrusted-data id="[A-Za-z0-9]+">/;

function factsOf(userText: string): DraftFacts | null {
  const block = FACTS_BLOCK.exec(userText)?.[1];
  if (block === undefined) return null;
  try {
    const parsed = JSON.parse(block) as Partial<DraftFacts>;
    const kind = draftKindSchema.safeParse(parsed.kind);
    if (!kind.success || typeof parsed.orderNo !== "string") return null;
    return parsed as DraftFacts;
  } catch {
    return null;
  }
}

function updateOf(facts: UpdateFacts): { subject: string; body: string } {
  return {
    subject: `Update on your order ${facts.customerPoReference}`,
    body: [
      "Hello,",
      "",
      `This is an update on your order ${facts.customerPoReference} (our reference ${facts.orderNo}).`,
      "",
      [facts.status ?? "Your order is being handled.", facts.shipping]
        .filter((sentence) => sentence !== null)
        .join(" "),
      "",
      "Items on the order:",
      ...facts.lines.map(
        (line) => `- ${line.quantity} x ${line.description} (${line.itemNo})`,
      ),
      "",
      SIGN_OFF,
      ...(facts.lines.length < DRAFT_FACT_LINES
        ? []
        : ["", "(Only the first lines of a long order are listed here.)"]),
    ].join("\n"),
  };
}

function reviseOf(facts: RevisionFacts): { subject: string; body: string } {
  return {
    subject: `Please revise your order ${facts.customerPoReference}`,
    body: revisionBodyOf(facts),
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
  return mockJson({
    subject: written.subject.slice(0, 150),
    body: written.body.slice(0, 2000),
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

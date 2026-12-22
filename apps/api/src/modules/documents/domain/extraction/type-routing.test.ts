import type {
  DocumentTypeReason,
  ReadableDocumentType,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { mustBeChosen, readerOf, type RoutingFacts } from "./type-routing.js";

const facts = (over: Partial<RoutingFacts> = {}): RoutingFacts => ({
  type: "CUSTOMER_PO",
  confidence: 0.95,
  reasons: ["found_where_pointed"],
  unknownReasons: false,
  decidedType: null,
  ...over,
});

/** Whether the PO reader runs next, with only the PO read now: the draft rules as they were. */
const readsPo = (given: RoutingFacts): boolean =>
  readerOf(given, ["CUSTOMER_PO"]) === "CUSTOMER_PO";

const withReasons = (...reasons: DocumentTypeReason[]): RoutingFacts =>
  facts({ reasons });

describe("which types go on to the PO reader (S7)", () => {
  it("lets a Customer PO draft go on when its cited words were found, are visible and name it", () => {
    expect(readsPo(facts())).toBe(true);
  });

  it("lets it go on with reasons that only note where the words were found", () => {
    expect(
      readsPo(withReasons("found_elsewhere", "matched_ignoring_spacing")),
    ).toBe(true);
  });

  it("stops it when nothing was found, a cited piece is hidden or instruction-like, or the words name another type", () => {
    for (const reason of [
      "not_found_on_page",
      "hidden_text",
      "instruction_text",
      "title_does_not_name_type",
    ] as const) {
      expect(readsPo(withReasons(reason)), reason).toBe(false);
    }
  });

  it("stops it for each doubtful reason: a title that is not one, an unsure reader or line, a close match, text hidden or speaking elsewhere", () => {
    for (const reason of [
      "cited_words_not_a_title",
      "reader_unsure",
      "line_unsure",
      "line_faint",
      "close_match",
      "document_hidden_text",
      "document_instruction_text",
    ] as const) {
      expect(readsPo(withReasons(reason)), reason).toBe(false);
    }
  });

  it("lets a page read by a model go on when that is the only doubt, and stops it with any other", () => {
    expect(
      readsPo(facts({ confidence: 0.85, reasons: ["text_read_by_model"] })),
    ).toBe(true);
    expect(
      readsPo(
        facts({
          confidence: 0.6,
          reasons: ["text_read_by_model", "cited_words_not_a_title"],
        }),
      ),
    ).toBe(false);
  });

  it("stops a page read by a model when the reader was only probably right or the words were found elsewhere, as the confidence would anywhere else", () => {
    for (const reason of ["reader_probable", "found_elsewhere"] as const) {
      expect(
        readsPo(
          facts({ confidence: 0.8, reasons: ["text_read_by_model", reason] }),
        ),
        reason,
      ).toBe(false);
      expect(
        readsPo(facts({ confidence: 0.8, reasons: [reason] })),
        reason,
      ).toBe(false);
    }
    expect(
      readsPo(
        facts({
          confidence: 0.85,
          reasons: ["text_read_by_model", "matched_ignoring_spacing"],
        }),
      ),
    ).toBe(true);
  });

  it("stops it when the type is uncertain, whatever its reasons", () => {
    expect(readsPo(facts({ confidence: 0.6 }))).toBe(false);
    expect(readsPo(facts({ confidence: 0.45, reasons: [] }))).toBe(false);
  });

  it("stops it when an unknown reason was read", () => {
    expect(readsPo(facts({ unknownReasons: true }))).toBe(false);
  });

  it("never reads another type from a draft", () => {
    expect(readsPo(facts({ type: "PACKING_LIST" }))).toBe(false);
    expect(readsPo(facts({ type: "OTHER" }))).toBe(false);
  });

  it("always reads a decided Customer PO, and never a decided other type, whatever the draft", () => {
    expect(
      readsPo(
        facts({
          decidedType: "CUSTOMER_PO",
          confidence: 0.2,
          reasons: ["hidden_text", "not_found_on_page"],
          unknownReasons: true,
          type: "OTHER",
        }),
      ),
    ).toBe(true);
    expect(readsPo(facts({ decidedType: "PACKING_LIST" }))).toBe(false);
    expect(readsPo(facts({ decidedType: "OTHER" }))).toBe(false);
  });
});

const ALL_READABLE: readonly ReadableDocumentType[] = [
  "CUSTOMER_PO",
  "PROFORMA_INVOICE",
  "SALES_INVOICE",
  "PACKING_LIST",
];

describe("which reader runs next, by the type a person decided (S2)", () => {
  it("reads a decided type as itself when it is read now", () => {
    for (const type of ALL_READABLE) {
      expect(readerOf(facts({ decidedType: type }), ALL_READABLE), type).toBe(
        type,
      );
    }
  });

  it("reads a decided type only when its reader is switched on", () => {
    const now: readonly ReadableDocumentType[] = [
      "CUSTOMER_PO",
      "PACKING_LIST",
    ];
    expect(readerOf(facts({ decidedType: "PACKING_LIST" }), now)).toBe(
      "PACKING_LIST",
    );
    expect(
      readerOf(facts({ decidedType: "PROFORMA_INVOICE" }), now),
    ).toBeNull();
    expect(readerOf(facts({ decidedType: "SALES_INVOICE" }), now)).toBeNull();
  });

  it("never reads a decided AWB, bill of lading or other", () => {
    for (const type of ["AWB", "BILL_OF_LADING", "OTHER"] as const) {
      expect(
        readerOf(facts({ decidedType: type }), ALL_READABLE),
        type,
      ).toBeNull();
    }
  });

  it("reads no draft of a PI, an invoice or a packing list, whatever its evidence (S2)", () => {
    const drafts: RoutingFacts[] = [];
    for (const type of ALL_READABLE.filter((t) => t !== "CUSTOMER_PO")) {
      drafts.push(
        facts({ type }),
        facts({ type, confidence: 0.98, reasons: [] }),
        facts({ type, confidence: 0.85, reasons: ["text_read_by_model"] }),
        facts({
          type,
          confidence: 0.8,
          reasons: ["text_read_by_model", "reader_probable"],
        }),
        facts({ type, confidence: 0.4, reasons: ["not_found_on_page"] }),
      );
    }
    for (const draft of drafts) {
      expect(readerOf(draft, ALL_READABLE), draft.type).toBeNull();
    }
  });

  it("still reads a clear PO draft at once, with every type switched on", () => {
    expect(readerOf(facts(), ALL_READABLE)).toBe("CUSTOMER_PO");
  });

  it("reads no PO draft when the PO is not read now", () => {
    expect(readerOf(facts(), ["PACKING_LIST"])).toBeNull();
  });
});

describe("which types a person must choose (S8)", () => {
  it("is true for hidden_text, for instruction_text and for an unknown reason", () => {
    expect(mustBeChosen(withReasons("hidden_text"))).toBe(true);
    expect(mustBeChosen(withReasons("instruction_text"))).toBe(true);
    expect(mustBeChosen(facts({ unknownReasons: true }))).toBe(true);
  });

  it("is false otherwise, decided or not", () => {
    expect(mustBeChosen(withReasons("not_found_on_page"))).toBe(false);
    expect(mustBeChosen(withReasons("cited_words_not_a_title"))).toBe(false);
    expect(
      mustBeChosen(facts({ decidedType: "OTHER", reasons: ["reader_unsure"] })),
    ).toBe(false);
  });

  it("stays true after a decision, so the page never offers Confirm type", () => {
    expect(
      mustBeChosen(facts({ decidedType: "OTHER", reasons: ["hidden_text"] })),
    ).toBe(true);
  });
});

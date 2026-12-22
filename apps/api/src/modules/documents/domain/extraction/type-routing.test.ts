import type { DocumentTypeReason } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import {
  mustBeChosen,
  readsPoFields,
  type RoutingFacts,
} from "./type-routing.js";

const facts = (over: Partial<RoutingFacts> = {}): RoutingFacts => ({
  type: "CUSTOMER_PO",
  confidence: 0.95,
  reasons: ["found_where_pointed"],
  unknownReasons: false,
  decidedType: null,
  ...over,
});

const withReasons = (...reasons: DocumentTypeReason[]): RoutingFacts =>
  facts({ reasons });

describe("which types go on to the PO reader (S7)", () => {
  it("lets a Customer PO draft go on when its cited words were found, are visible and name it", () => {
    expect(readsPoFields(facts())).toBe(true);
  });

  it("lets it go on with reasons that only note where the words were found", () => {
    expect(
      readsPoFields(withReasons("found_elsewhere", "matched_ignoring_spacing")),
    ).toBe(true);
  });

  it("stops it when nothing was found, a cited piece is hidden or instruction-like, or the words name another type", () => {
    for (const reason of [
      "not_found_on_page",
      "hidden_text",
      "instruction_text",
      "title_does_not_name_type",
    ] as const) {
      expect(readsPoFields(withReasons(reason)), reason).toBe(false);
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
      expect(readsPoFields(withReasons(reason)), reason).toBe(false);
    }
  });

  it("lets a page read by a model go on when that is the only doubt, and stops it with any other", () => {
    expect(
      readsPoFields(
        facts({ confidence: 0.85, reasons: ["text_read_by_model"] }),
      ),
    ).toBe(true);
    expect(
      readsPoFields(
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
        readsPoFields(
          facts({ confidence: 0.8, reasons: ["text_read_by_model", reason] }),
        ),
        reason,
      ).toBe(false);
      expect(
        readsPoFields(facts({ confidence: 0.8, reasons: [reason] })),
        reason,
      ).toBe(false);
    }
    expect(
      readsPoFields(
        facts({
          confidence: 0.85,
          reasons: ["text_read_by_model", "matched_ignoring_spacing"],
        }),
      ),
    ).toBe(true);
  });

  it("stops it when the type is uncertain, whatever its reasons", () => {
    expect(readsPoFields(facts({ confidence: 0.6 }))).toBe(false);
    expect(readsPoFields(facts({ confidence: 0.45, reasons: [] }))).toBe(false);
  });

  it("stops it when an unknown reason was read", () => {
    expect(readsPoFields(facts({ unknownReasons: true }))).toBe(false);
  });

  it("never reads another type", () => {
    expect(readsPoFields(facts({ type: "PACKING_LIST" }))).toBe(false);
    expect(readsPoFields(facts({ type: "OTHER" }))).toBe(false);
  });

  it("always reads a decided Customer PO, and never a decided other type, whatever the draft", () => {
    expect(
      readsPoFields(
        facts({
          decidedType: "CUSTOMER_PO",
          confidence: 0.2,
          reasons: ["hidden_text", "not_found_on_page"],
          unknownReasons: true,
          type: "OTHER",
        }),
      ),
    ).toBe(true);
    expect(readsPoFields(facts({ decidedType: "PACKING_LIST" }))).toBe(false);
    expect(readsPoFields(facts({ decidedType: "OTHER" }))).toBe(false);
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

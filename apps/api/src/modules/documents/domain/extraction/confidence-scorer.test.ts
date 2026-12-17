import {
  DOCUMENT_EVIDENCE_OUTCOMES,
  DOCUMENT_FIELD_CERTAINTIES,
  type DocumentFieldCertainty,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import {
  CEILINGS,
  CERTAINTY_LEVELS,
  ConfidenceScorer,
  type CheckCap,
  type ScoreFacts,
} from "./confidence-scorer.js";
import type { Evidence } from "./evidence-verifier.js";

type Outcome = Evidence["outcome"];

const evidence = (
  outcome: Outcome,
  patch: Partial<ScoreFacts["evidence"]> = {},
): ScoreFacts["evidence"] => ({
  outcome,
  segmentIds: outcome === "absent" ? [] : ["s1"],
  hidden: [],
  idsDropped: false,
  modelRead: null,
  ...patch,
});

function facts(patch: Partial<ScoreFacts> = {}): ScoreFacts {
  return {
    kind: "text",
    certainty: "clear",
    evidence: evidence("exact"),
    instruction: false,
    reading: { ok: true, value: "x", fromSymbol: false },
    caps: [],
    confirms: [],
    ...patch,
  };
}

const scorer = new ConfidenceScorer();
const HIGH = new ConfidenceScorer({
  clear: 0.99,
  probable: 0.97,
  unsure: 0.96,
});

describe("the confidence of a field", () => {
  it("gives each certainty against each outcome at the default levels", () => {
    const rows: readonly (readonly [
      DocumentFieldCertainty,
      Outcome,
      number,
    ])[] = [
      ["clear", "exact", 0.95],
      ["clear", "normalised", 0.92],
      ["clear", "relocated", 0.85],
      ["clear", "close", 0.75],
      ["clear", "absent", 0.4],
      ["probable", "exact", 0.8],
      ["unsure", "exact", 0.55],
    ];
    for (const [certainty, outcome, expected] of rows) {
      const reading = outcome === "absent" ? null : facts().reading;
      const score = scorer.score(
        facts({ certainty, evidence: evidence(outcome), reading }),
      );
      expect(score.confidence, `${certainty} ${outcome}`).toBe(expected);
    }
    expect(CERTAINTY_LEVELS).toEqual({
      clear: 0.95,
      probable: 0.8,
      unsure: 0.55,
    });
  });

  it("caps at each ceiling, the exact ones included, with higher levels", () => {
    const several = evidence("exact", { segmentIds: ["s1", "s2"] });
    const rows: readonly (readonly [string, Partial<ScoreFacts>, number])[] = [
      ["exact", {}, CEILINGS.exact],
      ["exact, several segments", { evidence: several }, CEILINGS.exactSeveral],
      ["normalised", { evidence: evidence("normalised") }, 0.92],
      ["relocated", { evidence: evidence("relocated") }, 0.85],
      ["close", { evidence: evidence("close") }, 0.75],
      ["absent", { evidence: evidence("absent"), reading: null }, 0.4],
      [
        "hidden",
        { evidence: evidence("exact", { hidden: ["white_text"] }) },
        0.45,
      ],
      ["instruction", { instruction: true }, 0.45],
      [
        "date_ambiguous",
        { reading: { ok: false, problem: "date_ambiguous" } },
        0.5,
      ],
      [
        "number_ambiguous",
        { reading: { ok: false, problem: "number_ambiguous" } },
        0.5,
      ],
      ["bad_format", { reading: { ok: false, problem: "bad_format" } }, 0.5],
      ["customer_is_supplier", { caps: ["customer_is_supplier"] }, 0.5],
      ["line_does_not_multiply", { caps: ["line_does_not_multiply"] }, 0.6],
      ["line_rows_differ", { caps: ["line_rows_differ"] }, 0.6],
      ["total_does_not_add_up", { caps: ["total_does_not_add_up"] }, 0.6],
      ["same_text_in_two_lines", { caps: ["same_text_in_two_lines"] }, 0.6],
      ["line_not_checked", { caps: ["line_not_checked"] }, 0.85],
      ["total_not_checked", { caps: ["total_not_checked"] }, 0.85],
      [
        "currency from a symbol",
        { reading: { ok: true, value: "USD", fromSymbol: true } },
        0.85,
      ],
      ["document_hidden_text", { caps: ["document_hidden_text"] }, 0.85],
      [
        "document_instruction_text",
        { caps: ["document_instruction_text"] },
        0.85,
      ],
    ];
    for (const [name, patch, expected] of rows) {
      expect(HIGH.score(facts(patch)).confidence, name).toBe(expected);
    }
    // The levels still bind below a ceiling that is higher.
    expect(HIGH.score(facts({ certainty: "unsure" })).confidence).toBe(0.96);
    expect(HIGH.score(facts({ certainty: "probable" })).confidence).toBe(0.97);
  });

  it("takes the lowest of several caps and lists every reason in the list's order", () => {
    const score = scorer.score(
      facts({
        kind: "money",
        certainty: "probable",
        evidence: evidence("exact", {
          segmentIds: ["s1", "s2"],
          hidden: ["tiny_text"],
          idsDropped: true,
        }),
        instruction: true,
        caps: ["document_hidden_text", "line_does_not_multiply"],
        confirms: ["line_adds_up"],
      }),
    );
    expect(score.confidence).toBe(0.45);
    expect(score.uncertain).toBe(true);
    expect(score.reasons).toEqual([
      "hidden_text",
      "instruction_text",
      "line_does_not_multiply",
      "reader_probable",
      "document_hidden_text",
      "ids_dropped",
      "found_where_pointed",
      "format_checked",
      "line_adds_up",
    ]);
    // A reason that does not bind is still listed, once.
    const repeated = scorer.score(
      facts({ caps: ["line_not_checked", "line_not_checked"] }),
    );
    expect(
      repeated.reasons.filter((r) => r === "line_not_checked"),
    ).toHaveLength(1);
  });

  it("refuses a level of 1 or 0", () => {
    for (const bad of [1, 0, -0.1, 1.2, Number.NaN]) {
      expect(
        () => new ConfidenceScorer({ clear: bad, probable: 0.8, unsure: 0.55 }),
      ).toThrow(RangeError);
      expect(
        () => new ConfidenceScorer({ clear: 0.95, probable: 0.8, unsure: bad }),
      ).toThrow(RangeError);
    }
  });

  it("never gives 1, and never more than the level", () => {
    const caps: readonly CheckCap[] = [
      "line_does_not_multiply",
      "line_rows_differ",
      "total_does_not_add_up",
      "same_text_in_two_lines",
      "customer_is_supplier",
      "line_not_checked",
      "total_not_checked",
      "document_hidden_text",
      "document_instruction_text",
    ];
    const levelSets = [
      CERTAINTY_LEVELS,
      { clear: 0.99, probable: 0.97, unsure: 0.96 },
      { clear: 0.999, probable: 0.5, unsure: 0.01 },
    ];
    let cases = 0;
    for (const levels of levelSets) {
      const each = new ConfidenceScorer(levels);
      for (const certainty of DOCUMENT_FIELD_CERTAINTIES) {
        for (const outcome of DOCUMENT_EVIDENCE_OUTCOMES) {
          if (outcome === "not_printed") continue;
          for (const cap of [null, ...caps]) {
            for (const several of [false, true]) {
              const score = each.score(
                facts({
                  certainty,
                  evidence: evidence(outcome, {
                    segmentIds:
                      outcome === "absent"
                        ? []
                        : several
                          ? ["s1", "s2"]
                          : ["s1"],
                  }),
                  caps: cap === null ? [] : [cap],
                }),
              );
              cases += 1;
              expect(score.confidence).toBeLessThan(1);
              expect(score.confidence).toBeLessThanOrEqual(levels[certainty]);
              expect(score.confidence).toBeGreaterThan(0);
            }
          }
        }
      }
    }
    expect(cases).toBeGreaterThan(500);
  });

  it("calls a field uncertain below 0.9", () => {
    expect(scorer.score(facts()).uncertain).toBe(false);
    expect(
      scorer.score(facts({ evidence: evidence("normalised") })).uncertain,
    ).toBe(false);
    expect(
      scorer.score(facts({ evidence: evidence("relocated") })).uncertain,
    ).toBe(true);
    expect(scorer.score(facts({ certainty: "probable" })).uncertain).toBe(true);
    expect(scorer.score(facts({ caps: ["line_not_checked"] })).uncertain).toBe(
      true,
    );
  });
});

describe("the ceiling of a value a model read from a picture (ADR 0085)", () => {
  const readBy = (legibility: "clear" | "faint" | "unsure") =>
    scorer.score(
      facts({
        evidence: evidence("exact", { modelRead: legibility }),
        confirms: ["line_adds_up", "total_adds_up"],
      }),
    );

  it("caps a clear line at 0.85, a faint one at 0.70 and an unsure one at 0.45, whatever the quote", () => {
    expect(readBy("clear").confidence).toBe(0.85);
    expect(readBy("faint").confidence).toBe(0.7);
    expect(readBy("unsure").confidence).toBe(0.45);
  });

  it("holds even with the highest levels a reader could be given", () => {
    const score = HIGH.score(
      facts({ evidence: evidence("exact", { modelRead: "clear" }) }),
    );
    expect(score.confidence).toBe(0.85);
    expect(score.uncertain).toBe(true);
  });

  it("names the ceiling as a reason, and no positive that would suggest a certainty", () => {
    expect(readBy("clear").reasons).toContain("text_read_by_model");
    expect(readBy("faint").reasons).toEqual(
      expect.arrayContaining(["text_read_by_model", "line_faint"]),
    );
    expect(readBy("unsure").reasons).toEqual(
      expect.arrayContaining(["text_read_by_model", "line_unsure"]),
    );
    for (const legibility of ["clear", "faint", "unsure"] as const) {
      const reasons = readBy(legibility).reasons;
      for (const positive of [
        "found_where_pointed",
        "format_checked",
        "line_adds_up",
        "total_adds_up",
      ] as const) {
        expect(reasons, `${legibility} ${positive}`).not.toContain(positive);
      }
    }
  });

  it("leaves the same field on a PDF text layer at 0.98 with a clear reader and 0.95 as it was", () => {
    const text = scorer.score(facts({ evidence: evidence("exact") }));
    expect(text.confidence).toBe(0.95);
    expect(HIGH.score(facts({ evidence: evidence("exact") })).confidence).toBe(
      0.98,
    );
    expect(text.reasons).not.toContain("text_read_by_model");
  });

  it("applies the document-wide cap of 0.85 when a page was read by a model", () => {
    const score = HIGH.score(facts({ caps: ["text_read_by_model"] }));
    expect(score.confidence).toBe(0.85);
    expect(score.reasons).toContain("text_read_by_model");
  });
});

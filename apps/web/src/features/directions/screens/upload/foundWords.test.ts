import {
  DOCUMENT_BLOCKED_REASONS,
  DOCUMENT_EXTRACTION_WARNINGS,
  DOCUMENT_FAILED_REASONS,
  DOCUMENT_FIELD_REASONS,
  DOCUMENT_REFUSED_REASONS,
  DOCUMENT_STEP_KEYS,
  DOCUMENT_STEP_STATES,
  DOCUMENT_UNSUPPORTED_REASONS,
  PO_DOCUMENT_FIELD_KEYS,
} from "@orderpilot/shared";
import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { nameKey, lowering } from "./foundFields";
import { foundField } from "./fieldsHarness";

beforeAll(async () => {
  await i18n.loadNamespaces(["directions-intake"]);
});

/** A word that is there: a key that is missing comes back as the key itself. */
function word(key: string): string {
  const found = i18n.t(key, { ns: "directions-intake", defaultValue: "" });
  return typeof found === "string" ? found : "";
}

describe("every thing the page names has a word", () => {
  it.each(PO_DOCUMENT_FIELD_KEYS)("the field key %s", (key) => {
    expect(word(nameKey(key))).not.toBe("");
  });

  it.each(DOCUMENT_FIELD_REASONS)("the reason %s", (reason) => {
    expect(word(`found.reasons.${reason}`)).not.toBe("");
  });

  it.each(DOCUMENT_EXTRACTION_WARNINGS)("the warning %s", (warning) => {
    expect(word(`found.warnings.${warning}`)).not.toBe("");
  });

  it.each(["high", "medium", "low"])("the confidence band %s", (band) => {
    expect(word(`found.bands.${band}`)).not.toBe("");
  });

  it.each(DOCUMENT_UNSUPPORTED_REASONS)("the unsupported code %s", (code) => {
    expect(word(`readText.unsupported.${code}`)).not.toBe("");
  });

  it.each(DOCUMENT_BLOCKED_REASONS)("the blocked code %s", (code) => {
    expect(word(`readText.blocked.${code}`)).not.toBe("");
  });

  it.each(DOCUMENT_FAILED_REASONS)("the failed code %s", (code) => {
    expect(word(`readText.failed.${code}`)).not.toBe("");
  });

  it.each(DOCUMENT_REFUSED_REASONS)("the refused code %s", (code) => {
    expect(word(`readText.refused.${code}`)).not.toBe("");
  });

  it.each(DOCUMENT_STEP_KEYS)("the step %s", (key) => {
    expect(word(`readText.steps.${key}`)).not.toBe("");
  });

  it.each(DOCUMENT_STEP_STATES)("the step state %s", (state) => {
    expect(word(`readText.states.${state}`)).not.toBe("");
  });

  it("gives each field key its own word, so that two fields are never named alike", () => {
    const names = PO_DOCUMENT_FIELD_KEYS.map((key) => word(nameKey(key)));
    expect(new Set(names).size).toBe(names.length);
  });
});

describe("which reasons are shown as a reason to check", () => {
  it("leaves out the ones that confirm a reading or only note how it was made", () => {
    const shown = lowering(
      foundField({
        reasons: [
          "reader_unsure",
          "found_where_pointed",
          "format_checked",
          "line_adds_up",
          "total_adds_up",
          "matched_ignoring_spacing",
          "ids_dropped",
        ],
      }),
    );
    expect(shown).toEqual(["reader_unsure"]);
  });

  it("drops exactly six reasons and keeps every other one", () => {
    const dropped = DOCUMENT_FIELD_REASONS.filter(
      (reason) => !lowering(foundField({ reasons: [reason] })).includes(reason),
    );
    expect([...dropped].sort()).toEqual(
      [
        "found_where_pointed",
        "format_checked",
        "ids_dropped",
        "line_adds_up",
        "matched_ignoring_spacing",
        "total_adds_up",
      ].sort(),
    );
  });
});

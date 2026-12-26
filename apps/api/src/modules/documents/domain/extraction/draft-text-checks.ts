import type { FieldDraft } from "./priced-field-checks.js";

// A check of the drafts that depends on where text sits, not on what a type
// prints: every readable type with lines uses it (ADR 0078, decision 9).

/** One piece of text behind two lines means one was copied into the other. */
export function sameTextInTwoLines(drafts: readonly FieldDraft[]): void {
  const linesOf = new Map<string, Set<number>>();
  for (const draft of drafts) {
    if (draft.lineIndex === null) continue;
    for (const id of draft.evidence.segmentIds) {
      linesOf.set(id, (linesOf.get(id) ?? new Set()).add(draft.lineIndex));
    }
  }
  const repeated = new Set(
    [...linesOf.values()].filter((l) => l.size > 1).flatMap((l) => [...l]),
  );
  for (const draft of drafts) {
    if (draft.lineIndex !== null && repeated.has(draft.lineIndex)) {
      draft.caps.push("same_text_in_two_lines");
    }
  }
}

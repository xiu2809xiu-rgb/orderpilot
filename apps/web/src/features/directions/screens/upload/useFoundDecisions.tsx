import { useCallback, useEffect, useState } from "react";
import type { DocumentsFields200Data } from "@/lib/api/generated/model";
import { useSessionStore } from "@/stores/session";
import type { Decisions } from "./FoundColumn";
import type { FoundField } from "./foundFields";
import { ReviewRefusal } from "./ReviewRefusal";
import { editId, progressOf, typeLeftOf } from "./reviewState";
import { useFieldReview } from "./useFieldReview";

/**
 * Everything a person needs to decide the fields of one document, put
 * together for the page: whether they may (Support, by the permission, as the
 * server will check again), the review calls, which field is being edited,
 * where focus goes by id once what it goes to is drawn, and the words of a
 * refusal at the control that was refused. `decisions` is null for a role that
 * may not decide and for a confirmed document, which is read only.
 */
export function useFoundDecisions(
  documentId: string,
  result: DocumentsFields200Data | undefined,
  confirmed: boolean,
) {
  const can = useSessionStore(
    (state) => state.session?.permissions.includes("documents.review") ?? false,
  );
  // A decision removes the button that was pressed, and focus would fall to the page body.
  const [focusTo, setFocusTo] = useState<{ id: string; n: number } | null>(
    null,
  );
  const ask = useCallback((id: string) => {
    setFocusTo((before) => ({ id, n: (before?.n ?? 0) + 1 }));
  }, []);
  useEffect(() => {
    if (focusTo) globalThis.document.getElementById(focusTo.id)?.focus();
  }, [focusTo]);
  const review = useFieldReview(documentId, ask);
  const [editing, setEditing] = useState<string | null>(null);
  const fields = result?.fields ?? [];
  const warnings = result?.warnings ?? [];

  const refusal = (scope: "field" | "line" | "document", key: string) => {
    const shown = review.refusal;
    if (shown?.scope !== scope || shown.key !== key) return null;
    return (id: string) => (
      <ReviewRefusal
        refusal={shown}
        fields={fields}
        warnings={warnings}
        id={id}
      />
    );
  };
  const rowReview = (field: FoundField) => ({
    busy: review.busy,
    editing: editing === field.id,
    onConfirm: () => void review.confirmField(field),
    onEdit: () => {
      setEditing(field.id);
    },
    onReopen: () => void review.reopenField(field),
    onSave: async (value: string) => {
      const outcome = await review.correctField(field, value);
      if (outcome?.ok) {
        setEditing(null);
        ask(editId(field));
      }
      return outcome;
    },
    onCancel: () => {
      review.clearRefusal();
      setEditing(null);
      ask(editId(field));
    },
    onTyping: review.clearRefusal,
    refusal: refusal("field", field.id),
  });
  const decisions: Decisions | null =
    can && result && !confirmed
      ? {
          progress: progressOf(
            result.fields,
            result.lineStates,
            typeLeftOf(result.classification),
            Boolean(result.classification),
          ),
          busy: review.busy,
          rowReview,
          onDrop: (lineIndex) => void review.decideLine(lineIndex, "drop"),
          onRestore: (lineIndex) =>
            void review.decideLine(lineIndex, "restore"),
          onConfirm: () => void review.confirmDocument(),
          lineRefusal:
            review.refusal?.scope === "line"
              ? refusal("line", review.refusal.key)?.("found-line-refusal")
              : null,
          documentRefusal: refusal(
            "document",
            "document",
          )?.("found-document-refusal"),
        }
      : null;
  return {
    can,
    decisions,
    busy: review.busy,
    announcement: review.announcement,
    reopenDocument: () => void review.reopenDocument(),
    reopenRefusal: refusal("document", "document")?.("found-document-refusal"),
  };
}

import { useState } from "react";
import type { DocumentsFields200Data } from "@/lib/api/generated/model";
import { useSessionStore } from "@/stores/session";
import type { Decisions } from "./FoundColumn";
import type { FoundField } from "./foundFields";
import { ReviewRefusal } from "./ReviewRefusal";
import {
  editId,
  progressOf,
  questionsOf,
  type PayeeProgress,
} from "./reviewState";
import { useFieldReview } from "./useFieldReview";
import { useFocusTo } from "./useFocusTo";

/**
 * Everything a person needs to decide the fields of one document, put
 * together for the page: whether they may (Support, by the permission, as the
 * server will check again), the review calls, which field is being edited,
 * where focus goes by id once what it goes to is drawn, and the words of a
 * refusal at the control that was refused. `progress` is what is decided and
 * what is left, for every role, once the fields are there. `decisions` is null
 * for a role that may not decide and for a confirmed document, which is read
 * only.
 */
export function useFoundDecisions(
  documentId: string,
  result: DocumentsFields200Data | undefined,
  confirmed: boolean,
  payee: PayeeProgress,
) {
  const can = useSessionStore(
    (state) => state.session?.permissions.includes("documents.review") ?? false,
  );
  const ask = useFocusTo();
  const review = useFieldReview(documentId, ask, payee === "open");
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
    running: review.running,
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
  const progress = result
    ? progressOf(
        result.fields,
        result.lineStates,
        questionsOf(result.classification, payee),
      )
    : null;
  const decisions: Decisions | null =
    can && progress && !confirmed
      ? {
          progress,
          running: review.running,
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
    progress,
    decisions,
    running: review.running,
    announcement: review.announcement,
    reopenDocument: () => void review.reopenDocument(),
    reopenRefusal: refusal("document", "document")?.("found-document-refusal"),
  };
}

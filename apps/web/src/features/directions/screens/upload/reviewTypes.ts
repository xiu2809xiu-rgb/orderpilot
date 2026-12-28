import type { ReactNode } from "react";
import type { DocumentsRead200Data } from "@/lib/api/generated/model";
import type { Running } from "./reviewState";
import type { Outcome } from "./useFieldReview";

/** What one row needs to let a person decide its field. Absent, the row is only read. */
export interface RowReview {
  running: Running;
  editing: boolean;
  onConfirm: () => void;
  onEdit: () => void;
  onReopen: () => void;
  onSave: (value: string) => Promise<Outcome>;
  onCancel: () => void;
  onTyping: () => void;
  /** The words of this field's last refusal, as an alert with this id; null when it has none. */
  refusal: ((id: string) => ReactNode) | null;
}

/** The AI's reading of a document's type, with the person's decision beside it when there is one. */
export type Classification = NonNullable<
  DocumentsRead200Data["classification"]
>;

/** The type that stands: the person's decision when there is one, else what the AI read. */
export const effectiveType = (classification: Classification) =>
  classification.decision?.type ?? classification.type;

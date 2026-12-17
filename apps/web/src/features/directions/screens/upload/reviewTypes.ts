import type { ReactNode } from "react";
import type { Outcome } from "./useFieldReview";

/** What one row needs to let a person decide its field. Absent, the row is only read. */
export interface RowReview {
  busy: boolean;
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

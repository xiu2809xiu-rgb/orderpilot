import { Suspense, lazy } from "react";
import type { PackSubject } from "./AuditPackDialog";

// The dialog, its words and the search fields come when it is first opened, so
// that no page carries them for the few who take an audit pack.
const AuditPackDialog = lazy(() =>
  import("./AuditPackDialog").then((module) => ({
    default: module.AuditPackDialog,
  })),
);

/** The dialog while it is open, wherever it is opened from. */
export function LateAuditPackDialog({
  open,
  subject = null,
  onClose,
}: {
  open: boolean;
  /** What it is about, on a page that is about one record. */
  subject?: PackSubject | null;
  onClose: () => void;
}) {
  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <AuditPackDialog subject={subject} onClose={onClose} />
    </Suspense>
  );
}

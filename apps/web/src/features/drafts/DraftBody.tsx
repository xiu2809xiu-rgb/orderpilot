import type { Draft } from "@orderpilot/shared";
import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { DraftHistory } from "./DraftHistory";
import { DraftAddress } from "./DraftAddress";
import { DraftText } from "./DraftText";

/**
 * The read view. A discarded message is folded: who, when and why stay in
 * sight, and its text opens on a press.
 */
export function DraftBody({
  draft,
  subjectId,
}: {
  draft: Draft;
  subjectId: string;
}) {
  const { t } = useTranslation("drafts");
  const [open, setOpen] = useState(false);
  const panel = useId();
  const folds = draft.status === "DISCARDED";
  const shown = !folds || open;
  return (
    <>
      {folds ? (
        <p id={subjectId} className="fs-14 [overflow-wrap:anywhere]">
          {draft.subject}
        </p>
      ) : null}
      {folds ? (
        <button
          type="button"
          className="fs-14 inline-flex items-center gap-1 rounded-sm text-primary underline-offset-4 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none max-sm:min-h-11 pointer-coarse:min-h-11"
          aria-expanded={open}
          aria-controls={panel}
          onClick={() => {
            setOpen(!open);
          }}
        >
          <ChevronDown
            aria-hidden="true"
            className={open ? "size-4 rotate-180" : "size-4"}
          />
          {t(open ? "actions.hide" : "actions.show")}
        </button>
      ) : null}
      <div id={panel} hidden={!shown} className="space-y-s2">
        {shown ? (
          <>
            <div id={folds ? undefined : subjectId}>
              <DraftAddress draft={draft} />
            </div>
            <DraftText text={draft.body} />
          </>
        ) : null}
      </div>
      <DraftHistory draft={draft} />
    </>
  );
}

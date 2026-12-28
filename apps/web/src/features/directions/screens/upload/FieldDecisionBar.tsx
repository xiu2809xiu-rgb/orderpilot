import { useTranslation } from "react-i18next";
import { ProgressButton } from "@/components/common/ProgressButton";
import { Button } from "@/components/ui/button";
import type { FoundField } from "./foundFields";
import {
  confirmId,
  editId,
  isDecided,
  labelOf,
  mayConfirm,
  midSentence,
  reopenId,
  whileRunning,
  type Running,
} from "./reviewState";

/**
 * What a person can do with one field: Confirm when the value may stand as it
 * was read, Edit to type the right one, and Reopen once it is decided. A field
 * read from hidden or instruction-like text has no Confirm at all, because the
 * person has to type what the page shows. Every button is named by its field
 * and line, because a screen reader lists them out of their row. While a
 * decision is on its way the pressed one shows a ring and the others are off, so
 * a second press sends nothing.
 */
export function FieldDecisionBar({
  field,
  running,
  onConfirm,
  onEdit,
  onReopen,
}: {
  field: FoundField;
  running: Running;
  onConfirm: () => void;
  onEdit: () => void;
  onReopen: () => void;
}) {
  const { t } = useTranslation("directions-intake");
  const label = midSentence(labelOf(field, t));
  const decided = isDecided(field);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {decided ? null : mayConfirm(field) ? (
        <ProgressButton
          id={confirmId(field)}
          type="button"
          size="sm"
          variant="outline"
          {...whileRunning(running, confirmId(field))}
          aria-label={t("found.act.confirmLabel", { label })}
          onClick={onConfirm}
          className="pointer-coarse:h-11"
        >
          {t("found.act.confirm")}
        </ProgressButton>
      ) : null}
      <Button
        id={editId(field)}
        type="button"
        size="sm"
        variant="ghost"
        disabled={running !== null}
        aria-label={t("found.act.editLabel", { label })}
        onClick={onEdit}
        className="pointer-coarse:h-11"
      >
        {t("found.act.edit")}
      </Button>
      {decided ? (
        <ProgressButton
          id={reopenId(field)}
          type="button"
          size="sm"
          variant="ghost"
          {...whileRunning(running, reopenId(field))}
          aria-label={t("found.act.reopenLabel", { label })}
          onClick={onReopen}
          className="pointer-coarse:h-11"
        >
          {t("found.act.reopen")}
        </ProgressButton>
      ) : null}
    </div>
  );
}

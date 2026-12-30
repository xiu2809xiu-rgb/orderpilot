import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { ProgressButton } from "@/components/common/ProgressButton";
import { SelectMenu } from "@/components/common/SelectMenu";
import { UnsentText } from "@/components/form/UnsentText";
import { Button } from "@/components/ui/button";
import {
  CLASSIFIED_DOCUMENT_TYPES,
  type ReadableDocumentType,
} from "@orderpilot/shared";
import { readsNow } from "./typeNote";
import { TYPE_SELECT_ID } from "./useTypeDecision";

type ChosenType = (typeof CLASSIFIED_DOCUMENT_TYPES)[number];

/**
 * The choice of a type: a labelled select of the seven, which starts on "Choose
 * a type" so that nothing is chosen by being left alone. Save type is on once a
 * type is chosen that differs from the one that stands, and the page says
 * before it saves what a kind that is read will start, or that a kind other
 * than the one the fields were read as cannot be confirmed.
 */
export function TypeChange({
  standing,
  startsReading,
  readAs,
  busy,
  onSave,
  onCancel,
}: {
  /** The type that stands now, or null while nothing is decided and the AI's type is only a draft. */
  standing: ChosenType | null;
  /** True when choosing a kind that is read would start the reading of fields that were never read. */
  startsReading: boolean;
  /** The type the stored fields were read as, or null while none are stored. */
  readAs: ReadableDocumentType | null;
  busy: boolean;
  onSave: (type: ChosenType) => void;
  /** Absent when there is nothing to go back to: a type that must be chosen. */
  onCancel?: () => void;
}) {
  const { t } = useTranslation("directions-intake");
  const noteId = useId();
  const [picked, setPicked] = useState<ChosenType | null>(null);
  const reads = picked !== null && readsNow(picked);
  const noteWords = !reads
    ? null
    : startsReading
      ? t("type.changeNote", { type: t(`type.aNames.${picked}`) })
      : readAs !== null && readAs !== picked
        ? t("type.changeNoteRead", {
            readAs: t(`type.aNames.${readAs}`),
            type: t(`type.aNames.${picked}`),
          })
        : null;
  const warns = noteWords !== null;
  return (
    <div className="flex flex-col items-start gap-2">
      <UnsentText holds={picked !== null && picked !== standing} />
      <label htmlFor={TYPE_SELECT_ID} className="fs-14 font-medium">
        {t("type.actions.selectLabel")}
      </label>
      <SelectMenu
        id={TYPE_SELECT_ID}
        value={picked ?? ""}
        placeholder={t("type.actions.choose")}
        aria-describedby={warns ? noteId : undefined}
        className="max-w-64"
        options={CLASSIFIED_DOCUMENT_TYPES.map((type) => ({
          value: type,
          label: t(`type.names.${type}`),
        }))}
        onChange={setPicked}
      />
      {warns ? (
        <p id={noteId} className="fs-14 text-muted-foreground">
          {noteWords}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <ProgressButton
          type="button"
          variant="outline"
          size="sm"
          progress={busy ? "working" : "idle"}
          disabled={picked === null || picked === standing}
          onClick={() => {
            if (picked) onSave(picked);
          }}
          className="pointer-coarse:h-11"
        >
          {t("type.actions.save")}
        </ProgressButton>
        {onCancel ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={onCancel}
            className="pointer-coarse:h-11"
          >
            {t("type.actions.cancel")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

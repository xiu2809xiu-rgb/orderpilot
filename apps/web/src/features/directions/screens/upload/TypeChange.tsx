import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { UnsentText } from "@/components/form/UnsentText";
import { Button } from "@/components/ui/button";
import {
  CLASSIFIED_DOCUMENT_TYPES,
  type ReadableDocumentType,
} from "@orderpilot/shared";
import { readsNow } from "./typeNote";
import { TYPE_SELECT_ID } from "./useTypeDecision";

type ChosenType = (typeof CLASSIFIED_DOCUMENT_TYPES)[number];

const isType = (value: string): value is ChosenType =>
  (CLASSIFIED_DOCUMENT_TYPES as readonly string[]).includes(value);

/**
 * The choice of a type: a labelled native select of the seven, which starts on
 * a blank "Choose a type" so that nothing is chosen by being left alone. Save
 * type is on once a type is chosen that differs from the one that stands, and
 * the page says before it saves what a kind that is read will start, or that a
 * kind other than the one the fields were read as cannot be confirmed.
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
  const [chosen, setChosen] = useState("");
  const picked = isType(chosen) ? chosen : null;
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
      <select
        id={TYPE_SELECT_ID}
        value={chosen}
        aria-describedby={warns ? noteId : undefined}
        onChange={(event) => {
          setChosen(event.target.value);
        }}
        className="fs-14 h-9 w-full max-w-64 rounded-md border border-border bg-background px-2 text-foreground pointer-coarse:h-11"
      >
        <option value="">{t("type.actions.choose")}</option>
        {CLASSIFIED_DOCUMENT_TYPES.map((type) => (
          <option key={type} value={type}>
            {t(`type.names.${type}`)}
          </option>
        ))}
      </select>
      {warns ? (
        <p id={noteId} className="fs-14 text-muted-foreground">
          {noteWords}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy || picked === null || picked === standing}
          onClick={() => {
            if (picked) onSave(picked);
          }}
          className="pointer-coarse:h-11"
        >
          {t("type.actions.save")}
        </Button>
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

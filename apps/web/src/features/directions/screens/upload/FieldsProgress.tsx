import { useTranslation } from "react-i18next";
import { labelOf, midSentence, payeeWaits, type Progress } from "./reviewState";

/** How many names of the fields still to decide the line gives before it counts the rest. */
const NAMED = 3;

/**
 * "7 of 9 decided", and in words what is left, so progress is never only a
 * bar or a colour. It counts the fields that need a person: the ones the
 * reader was unsure of, the required ones, the ones with no value and the ones
 * read from hidden text. The clear ones are confirmed as read with the document.
 */
export function FieldsProgress({ progress }: { progress: Progress }) {
  const { t } = useTranslation("directions-intake");
  const names = [
    ...(progress.typeLeft ? [t("found.progress.type")] : []),
    ...(payeeWaits(progress.payee) ? [t("found.progress.payee")] : []),
    ...progress.left.map((field) => midSentence(labelOf(field, t))),
  ];
  const shown = names.slice(0, NAMED).join(", ");
  const list =
    names.length > NAMED
      ? t("found.progress.more", { list: shown, count: names.length - NAMED })
      : shown;
  return (
    <p className="fs-14 text-foreground">
      <span className="numeral font-medium">
        {t("found.progress.decided", {
          decided:
            progress.decided +
            Number(progress.typed && !progress.typeLeft) +
            Number(progress.payee === "decided"),
          total:
            progress.total +
            Number(progress.typed) +
            Number(progress.payee !== null),
        })}
      </span>{" "}
      <span className="text-muted-foreground">
        {names.length === 0
          ? t("found.progress.done")
          : t("found.progress.left", { list })}
      </span>
    </p>
  );
}

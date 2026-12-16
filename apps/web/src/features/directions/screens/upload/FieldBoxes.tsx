import { useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  bringIntoView,
  boxId,
  nameKey,
  spoken,
  type FoundField,
} from "./foundFields";
import { exact, padded, percent } from "./boxPadding";
import type { Selection } from "./useFieldSelection";

/**
 * One button over the page for each field found on it, where its text is
 * printed. They are out of the tab order on purpose: the list is the way for a
 * keyboard, and a box only does for a pointer what its row does. Each is named
 * by its field and its value. The layer takes no pointer itself, so that the
 * page under it stays selectable. It is mounted once the page is drawn, which
 * is also when a box chosen from the list can be brought into view.
 */
export function FieldBoxes({
  fields,
  pageNo,
  selection,
  onChoose,
  onRevealed,
  approximate = false,
}: {
  fields: readonly FoundField[];
  pageNo: number;
  selection: Selection | null;
  onChoose: (field: FoundField) => void;
  onRevealed: (what: "box", n: number) => void;
  /** The boxes were placed by a model on a picture, so each is grown a little (ADR 0085). */
  approximate?: boolean;
}) {
  const { t } = useTranslation("directions-intake");
  const here = useMemo(
    () => fields.filter((field) => field.page === pageNo && field.box !== null),
    [fields, pageNo],
  );

  useEffect(() => {
    if (!selection?.revealBox) return;
    const field = here.find((candidate) => candidate.id === selection.id);
    if (!field) return;
    bringIntoView(document.getElementById(boxId(field)));
    onRevealed("box", selection.n);
  }, [selection, here, onRevealed]);

  return (
    <div
      role="group"
      aria-label={t("found.boxes")}
      data-slot="field-boxes"
      className="pointer-events-none absolute inset-0"
    >
      {here.map((field) => {
        const [x, y, width, height] = (approximate ? padded : exact)(
          field.box ?? [],
        );
        return (
          <button
            key={field.id}
            id={boxId(field)}
            type="button"
            tabIndex={-1}
            aria-label={t("found.boxLabel", {
              label: t(nameKey(field.key)),
              value: spoken(field),
            })}
            data-selected={selection?.id === field.id}
            data-uncertain={field.uncertain}
            data-approximate={approximate}
            data-confirmed={field.review.status !== "PENDING"}
            onClick={() => {
              onChoose(field);
            }}
            className="dx-box pointer-events-auto absolute"
            style={{
              left: percent(x),
              top: percent(y),
              width: percent(width),
              height: percent(height),
            }}
          />
        );
      })}
    </div>
  );
}

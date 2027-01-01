import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { DocumentsPages200DataPagesItem } from "@/lib/api/generated/model";
import { exact, padded, percent } from "./boxPadding";
import { bringIntoView } from "./foundFields";
import type { ShownLine } from "./useShownLine";

/**
 * The box of the line a person asked to see: one they chose in "Text the AI
 * read", or the one a document's type or its payee was read from. It is mounted
 * once the page is drawn, which is when it can be brought into view. It is not
 * a button: a line is chosen in the list, which is the way for a keyboard. On a
 * page that a model read the box is padded, since a model's own is approximate.
 */
export function LineBox({
  page,
  line,
  onRevealed,
}: {
  page: DocumentsPages200DataPagesItem | undefined;
  line: ShownLine | null;
  onRevealed: () => void;
}) {
  const { t } = useTranslation("directions-intake");
  const box = useRef<HTMLDivElement>(null);
  const segment = page?.segments.find(
    (candidate) => candidate.id === line?.segmentId,
  );
  const reveal = line?.reveal === true && segment !== undefined;
  useEffect(() => {
    if (!reveal) return;
    bringIntoView(box.current);
    onRevealed();
  }, [reveal, onRevealed]);

  if (!segment) return null;
  const place = page?.readBy === "MODEL" ? padded : exact;
  const [x, y, width, height] = place(segment.box);
  return (
    <div
      ref={box}
      data-slot="line-box"
      role="img"
      aria-label={t("modelRead.lines.boxLabel")}
      className="dx-box pointer-events-none absolute"
      data-selected="true"
      style={{
        left: percent(x),
        top: percent(y),
        width: percent(width),
        height: percent(height),
      }}
    />
  );
}

import { useTranslation } from "react-i18next";
import type { DocumentsPages200DataPagesItem } from "@/lib/api/generated/model";
import { padded, percent } from "./boxPadding";

/**
 * The box of the line a person chose in "Text the AI read", drawn over the
 * picture. It is not a button: a line is chosen in the list, which is the way
 * for a keyboard. The box is the model's own, padded, so it is approximate.
 */
export function LineBox({
  page,
  segmentId,
}: {
  page: DocumentsPages200DataPagesItem | undefined;
  segmentId: string | null;
}) {
  const { t } = useTranslation("directions-intake");
  const segment = page?.segments.find(
    (candidate) => candidate.id === segmentId,
  );
  if (!segment) return null;
  const [x, y, width, height] = padded(segment.box);
  return (
    <div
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

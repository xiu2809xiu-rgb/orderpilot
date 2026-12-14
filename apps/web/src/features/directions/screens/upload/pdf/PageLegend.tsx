import { DOCUMENT_HIDDEN_REASONS } from "@orderpilot/shared";
import { useTranslation } from "react-i18next";
import type { DocumentsPages200DataPagesItemSegmentsItem } from "@/lib/api/generated/model";
import "../upload.css";
import "./pdf.css";

type Segment = DocumentsPages200DataPagesItemSegmentsItem;

/** The reasons this page's segments are flagged hidden for, in the order the shared list names them. */
function reasonsOf(segments: readonly Segment[]) {
  const found = new Set<string>();
  for (const segment of segments) {
    for (const flag of segment.flags) {
      if (flag.flag === "hidden") found.add(flag.reason);
    }
  }
  return DOCUMENT_HIDDEN_REASONS.filter((reason) => found.has(reason));
}

/**
 * Under the page: what the outlines are, and only the flags this page has. It
 * says the text was found by the server's checks, and never that the page is
 * safe: a page with no flags says nothing about the file.
 */
export function PageLegend({
  segments,
  plain = true,
}: {
  segments: readonly Segment[];
  /** False under the boxes of the fields: the plain and the rotated outlines are not drawn then, so the legend leaves them out. */
  plain?: boolean;
}) {
  const { t } = useTranslation("directions-intake");
  if (segments.length === 0) return null;
  const reasons = reasonsOf(segments);
  if (!plain && reasons.length === 0) return null;
  const rotated =
    plain &&
    segments.some((segment) =>
      segment.flags.some((flag) => flag.flag === "rotated"),
    );
  return (
    <section
      aria-label={t("pageView.legend.title")}
      className="flex flex-col gap-s2"
    >
      <p className="fs-14 text-muted-foreground">
        {t(plain ? "pageView.legend.intro" : "pageView.legend.introHidden")}
      </p>
      <ul className="fs-14 flex flex-col gap-s1">
        {plain ? (
          <li className="flex items-center gap-s2">
            <span aria-hidden="true" className="dx-pdf-swatch" />
            {t("pageView.legend.found")}
          </li>
        ) : null}
        {rotated ? (
          <li className="flex items-center gap-s2">
            <span
              aria-hidden="true"
              className="dx-pdf-swatch"
              data-rotated="true"
            />
            {t("pageView.legend.rotated")}
          </li>
        ) : null}
        {reasons.map((reason) => (
          <li key={reason} className="flex items-center gap-s2">
            <span
              aria-hidden="true"
              className="dx-pdf-swatch"
              data-hidden="true"
            />
            {t("pageView.legend.hidden", {
              reason: t(`pageView.legend.reasons.${reason}`),
            })}
          </li>
        ))}
      </ul>
    </section>
  );
}

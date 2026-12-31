import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { useMediaQuery, REDUCED_MOTION } from "@/lib/useMediaQuery";

/** The canvas that pdf.js draws a page on, over the whole sheet. It fades in once it is drawn, unless the person asked for less motion. */
export function PageCanvas({
  canvas,
  name,
  pageNo,
  describedBy,
  drawn,
}: {
  canvas: RefObject<HTMLCanvasElement | null>;
  name: string;
  pageNo: number;
  /** The id of the words that say what the page holds. */
  describedBy: string;
  drawn: boolean;
}) {
  const { t } = useTranslation("directions-intake");
  const reduced = useMediaQuery(REDUCED_MOTION);
  return (
    <canvas
      ref={canvas}
      // A canvas holds nothing assistive technology can read: role img with a label and a description names it.
      // eslint-disable-next-line jsx-a11y/no-interactive-element-to-noninteractive-role
      role="img"
      aria-label={t("pageView.canvasLabel", { page: pageNo, name })}
      aria-describedby={describedBy}
      data-drawn={drawn}
      data-fade={!reduced}
      className="dx-pdf-canvas absolute inset-0 size-full"
    />
  );
}

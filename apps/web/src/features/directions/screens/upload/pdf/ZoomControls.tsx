import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { formatPercent } from "@/lib/format";
import { useHasChanged } from "../useHasChanged";
import { LARGEST, WHOLE, type Zoom, type ZoomMove } from "./zoom";

/**
 * Smaller, how large the page stands, and larger. The figure is a button too:
 * it takes the page back to its whole width. At either end a button is
 * aria-disabled and does nothing, instead of disabled: a disabled button drops
 * focus, and a person who zooms with the keyboard would lose their place. Each
 * change is read out once: by the figure while it has the focus, as its own name
 * changes, and by the status under it otherwise.
 */
export function ZoomControls({
  zoom,
  onMove,
}: {
  zoom: Zoom;
  onMove: (by: ZoomMove) => void;
}) {
  const { t } = useTranslation("directions-intake");
  const percent = formatPercent(zoom);
  const changed = useHasChanged(percent);
  const [onFigure, setOnFigure] = useState(false);
  const whole = zoom === WHOLE;
  const largest = zoom === LARGEST;
  return (
    <div
      role="group"
      aria-label={t("pageView.zoom.label")}
      className="flex shrink-0 items-center"
    >
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={t("pageView.zoom.out")}
        aria-keyshortcuts="-"
        aria-disabled={whole}
        onClick={() => {
          if (!whole) onMove("out");
        }}
      >
        <Minus aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-label={
          whole
            ? t("pageView.zoom.level", { percent })
            : t("pageView.zoom.back", { percent, whole: formatPercent(WHOLE) })
        }
        aria-keyshortcuts="0"
        aria-disabled={whole}
        onClick={() => {
          if (!whole) onMove("whole");
        }}
        onFocus={() => {
          setOnFigure(true);
        }}
        onBlur={() => {
          setOnFigure(false);
        }}
        className="numeral min-w-14 px-1"
      >
        {percent}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={t("pageView.zoom.in")}
        aria-keyshortcuts="Plus"
        aria-disabled={largest}
        onClick={() => {
          if (!largest) onMove("in");
        }}
      >
        <Plus aria-hidden="true" />
      </Button>
      <span
        role="status"
        aria-live={onFigure ? "off" : undefined}
        className="sr-only"
      >
        {changed ? t("pageView.zoom.level", { percent }) : null}
      </span>
    </div>
  );
}

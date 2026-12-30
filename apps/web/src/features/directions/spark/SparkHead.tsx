import { Copy, Square, SquarePen, X } from "lucide-react";
import type { MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { Dialog } from "radix-ui";
import { Button } from "@/components/ui/button";
import { SparkOrb } from "./orb/SparkOrb";
import type { OrbState } from "./orb/orbPalette";

interface SparkHeadProps {
  state: OrbState;
  /** True while the panel fills the page's width, like a maximised window. */
  maximised: boolean;
  /** Leaves the conversation for a new one. Null while there is none to leave. */
  onNew: (() => void) | null;
  onToggleMaximised: () => void;
  onClose: () => void;
}

const BUTTON = "text-muted-foreground hover:text-foreground";

/**
 * The head of the panel, one row: the orb as an icon by the name, what Spark is
 * doing under it, and the buttons. It works like a window's title bar: Maximise
 * (a square) and Restore (two squares) sit beside Close, and a double click on
 * the head itself does the same.
 */
export function SparkHead({
  state,
  maximised,
  onNew,
  onToggleMaximised,
  onClose,
}: SparkHeadProps) {
  const { t } = useTranslation("directions-spark");
  const size = maximised ? t("restore") : t("maximise");
  // A double click on one of the head's buttons is two clicks on that button, not a resize.
  const onDoubleClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target instanceof Element && event.target.closest("button")) {
      return;
    }
    onToggleMaximised();
  };
  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- a mouse shortcut for the Maximise button beside it, which keyboard and screen reader users have
    <div
      onDoubleClick={onDoubleClick}
      className="flex shrink-0 items-center gap-3 py-3 pr-3 pl-5 select-none"
    >
      <SparkOrb
        state={state}
        label={t(`orb.${state}`)}
        className="spark-head-orb"
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <Dialog.Title className="fs-18 font-semibold text-foreground">
          {t("title")}
        </Dialog.Title>
        <p className="fs-12 text-muted-foreground" role="status">
          {t(`status.${state === "thinking" ? "thinking" : "idle"}`)}
        </p>
        <Dialog.Description className="sr-only">
          {t("description")}
        </Dialog.Description>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {onNew ? (
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("new")}
            title={t("new")}
            onClick={onNew}
            className={BUTTON}
          >
            <SquarePen aria-hidden="true" />
          </Button>
        ) : null}
        {/* Hidden on a phone, where the panel already has the page's whole width. */}
        <Button
          variant="ghost"
          size="icon"
          aria-label={size}
          title={size}
          onClick={onToggleMaximised}
          className={`spark-size ${BUTTON}`}
        >
          {maximised ? (
            <Copy aria-hidden="true" />
          ) : (
            <Square aria-hidden="true" />
          )}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t("close")}
          title={t("close")}
          onClick={onClose}
          className={BUTTON}
        >
          <X aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

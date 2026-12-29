import { useId, type ComponentProps, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { ProgressButton } from "./ProgressButton";
import { HOLD_MS, useHold } from "./useHold";
import "./hold-button.css";

type HoldButtonProps = Pick<
  ComponentProps<typeof ProgressButton>,
  "className" | "disabled" | "progress" | "ref" | "size"
> & {
  /** What holding it does, such as "Hold to void order". */
  children: string;
  /** See `useHold`: whether what it needs, such as a reason, is there. */
  ready?: boolean;
  onConfirm: () => void;
};

/**
 * The button of a step that is hard to undo: it is held for a second and let
 * go, or pressed twice, so one press by habit does nothing. It always says what
 * comes next, and it is always red. Only for such a step: a hold that comes
 * every time is done without thinking.
 */
export function HoldButton({
  children,
  ready = true,
  onConfirm,
  progress,
  disabled = false,
  className,
  ...props
}: HoldButtonProps) {
  const { t } = useTranslation("components");
  const how = useId();
  const working = progress === "working";
  const { stage, handlers } = useHold({
    ready,
    off: working || disabled,
    onConfirm,
  });
  const isFull = stage === "full" || stage === "done";
  const says = [
    { words: children, shown: stage === "rest" || stage === "holding" },
    { words: t("hold.again"), shown: stage === "once" },
    { words: t("hold.letGo"), shown: isFull },
  ];

  return (
    <>
      <ProgressButton
        {...props}
        {...handlers}
        type="button"
        variant="destructive"
        progress={progress}
        disabled={disabled}
        aria-describedby={how}
        data-hold={working || isFull ? "full" : stage}
        className={cn(
          "hold-button",
          // The fill answers the finger, so the red under it stays as it is.
          "pointer-coarse:active:bg-destructive dark:pointer-coarse:active:bg-destructive/60",
          className,
        )}
        style={{ "--hold-time": `${String(HOLD_MS)}ms` } as CSSProperties}
      >
        <span aria-hidden="true" className="hold-fill" />
        <span className="hold-words">
          {says.map(({ words, shown }, index) => (
            <span key={index} aria-hidden={shown ? undefined : true}>
              {words}
            </span>
          ))}
        </span>
      </ProgressButton>
      <span id={how} hidden>
        {t("hold.how")}
      </span>
      {/* Beside the button, because nobody hears a status inside of one. */}
      <span role="status" className="sr-only">
        {stage === "once" ? t("hold.notYet") : null}
        {stage === "full" ? t("hold.letGo") : null}
      </span>
    </>
  );
}

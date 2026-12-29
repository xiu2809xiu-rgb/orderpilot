import type { LucideIcon } from "lucide-react";
import { useId } from "react";
import { ProgressButton } from "@/components/common/ProgressButton";
import type { Progress } from "@/components/common/useProgress";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

interface BarButtonProps {
  label: string;
  icon?: LucideIcon | undefined;
  primary?: boolean;
  /** Why it cannot run yet. The button stays in the Tab order and says so. */
  blocked?: string | undefined;
  shortcut?: string;
  /** What it shows of the save it started, or that Ctrl+S did. */
  progress?: Progress;
  onRun: () => void;
  /** Called when a blocked button is pressed, so the bar can say why in plain sight. */
  onBlockedPress?: () => void;
}

/**
 * One button of the form's action bar. A button that cannot run yet is not
 * plain `disabled`: it stays reachable, and its reason is a tooltip and is
 * read out. A tooltip does not open on a tap, so pressing it also asks the bar
 * to show the reason as text.
 *
 * The same tree is drawn blocked or not, so the button is one element for its
 * whole life. A press that began on a button the page then replaced (when the
 * form turned dirty, or a save began) ended on its parent and was lost.
 */
export function BarButton({
  label,
  icon: Icon,
  primary = false,
  blocked,
  shortcut,
  progress = "idle",
  onRun,
  onBlockedPress,
}: BarButtonProps) {
  const reasonId = useId();
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <ProgressButton
            type="button"
            variant={primary ? "default" : "outline"}
            size="sm"
            progress={progress}
            aria-disabled={blocked ? true : undefined}
            aria-describedby={blocked ? reasonId : undefined}
            aria-keyshortcuts={shortcut}
            className={cn(
              "pointer-coarse:h-11 aria-disabled:cursor-not-allowed",
              // As wide as with the line of the others, so nothing moves when
              // another button becomes the primary one.
              primary && "border border-transparent",
            )}
            onClick={() => {
              if (blocked) onBlockedPress?.();
              else onRun();
            }}
          >
            {Icon ? <Icon aria-hidden="true" /> : null}
            {label}
          </ProgressButton>
        </TooltipTrigger>
        {blocked ? <TooltipContent>{blocked}</TooltipContent> : null}
      </Tooltip>
      {blocked ? (
        <span id={reasonId} className="sr-only">
          {blocked}
        </span>
      ) : null}
    </>
  );
}

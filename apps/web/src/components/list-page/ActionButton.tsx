import type { LucideIcon } from "lucide-react";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

interface ActionButtonProps {
  label: string;
  icon?: LucideIcon | null | undefined;
  /** Why it cannot run yet. The button stays in the Tab order and says so. */
  blocked?: string | undefined;
  onRun: () => void;
}

/**
 * One button of the action bar. It is always secondary: the page's one
 * primary button is the head's, with its N key. A button that cannot run yet is
 * not plain `disabled`: it stays reachable and gives its reason.
 */
export function ActionButton({
  label,
  icon: Icon,
  blocked,
  onRun,
}: ActionButtonProps) {
  const reasonId = useId();
  const button = (
    <Button
      type="button"
      variant="outline"
      aria-disabled={blocked ? true : undefined}
      aria-describedby={blocked ? reasonId : undefined}
      className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
      onClick={() => {
        if (!blocked) onRun();
      }}
    >
      {Icon ? <Icon aria-hidden="true" /> : null}
      {label}
    </Button>
  );
  if (!blocked) return button;
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>{button}</TooltipTrigger>
        <TooltipContent>{blocked}</TooltipContent>
      </Tooltip>
      <span id={reasonId} className="sr-only">
        {blocked}
      </span>
    </>
  );
}

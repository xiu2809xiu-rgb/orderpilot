import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/**
 * The tooltip under a button of the top bar, or beside a button that has lines
 * under it. Loaded by `HintTip`, which decides when it is open. Its anchor is
 * an empty box over the button, so the button itself is not given to the
 * tooltip. It is there for its place only, so it is not visible: a check of
 * contrast says nothing about words that something visible lies over (#737).
 */
export default function HintTipBody({
  hint,
  open,
  side = "bottom",
  onOpenChange,
  onPointerEnter,
  onPointerLeave,
}: {
  hint: string;
  open: boolean;
  side?: "bottom" | "right";
  onOpenChange: (open: boolean) => void;
  /** The pointer on the tip keeps it open, so its text can be read: WCAG 2.2, 1.4.13. */
  onPointerEnter: () => void;
  onPointerLeave: () => void;
}) {
  return (
    <Tooltip open={open} onOpenChange={onOpenChange}>
      <TooltipTrigger asChild>
        <span
          aria-hidden="true"
          tabIndex={-1}
          className="pointer-events-none invisible absolute inset-0"
        />
      </TooltipTrigger>
      <TooltipContent
        side={side}
        className="fs-14"
        onPointerEnter={onPointerEnter}
        onPointerLeave={onPointerLeave}
      >
        {hint}
      </TooltipContent>
    </Tooltip>
  );
}

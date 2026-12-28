import type { ReactNode } from "react";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";

interface MenuActionProps {
  children: ReactNode;
  onRun: () => void;
  /** It cannot run now. A press then leaves the menu open. */
  off?: boolean;
  /** The id of the words that say why it is off. */
  reasonId?: string | undefined;
}

/**
 * A row of a menu that starts something. While it is off it stays within reach
 * of the arrow keys, so a screen reader still finds it, and can say why.
 */
export function MenuAction({
  children,
  onRun,
  off = false,
  reasonId,
}: MenuActionProps) {
  return (
    <DropdownMenuItem
      aria-disabled={off || undefined}
      aria-describedby={off ? reasonId : undefined}
      className="aria-disabled:cursor-not-allowed aria-disabled:text-muted-foreground aria-disabled:focus:text-muted-foreground"
      onSelect={(event) => {
        if (off) event.preventDefault();
        else onRun();
      }}
    >
      {children}
    </DropdownMenuItem>
  );
}

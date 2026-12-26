import { Plus } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import type { PrimaryAction } from "./primaryAction";

/**
 * The page's one primary button, with the N key's hint. It is a link when the
 * action is a way to another page and a plain button when it opens a dialog.
 */
export function PrimaryButton({ action }: { action: PrimaryAction }) {
  const Icon = action.icon ?? Plus;
  const content = (
    <>
      <Icon
        aria-hidden="true"
        className={action.busy ? "motion-safe:animate-spin" : undefined}
      />
      {action.label}
      <kbd
        aria-hidden="true"
        className="ml-1 hidden rounded border border-primary-foreground/40 px-1 font-mono text-xs opacity-80 md:inline"
      >
        N
      </kbd>
    </>
  );
  if (action.href && !action.disabled) {
    return (
      <Button asChild aria-keyshortcuts="N">
        <Link to={action.href}>{content}</Link>
      </Button>
    );
  }
  return (
    <Button
      onClick={action.busy ? undefined : action.onRun}
      disabled={action.disabled}
      aria-disabled={action.busy ? true : undefined}
      aria-busy={action.busy ? true : undefined}
      aria-keyshortcuts="N"
      className="aria-disabled:cursor-wait aria-disabled:opacity-70"
    >
      {content}
    </Button>
  );
}

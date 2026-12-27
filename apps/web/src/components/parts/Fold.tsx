import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * What most people never need, behind one quiet line: closed until it is asked
 * for. It is the browser's own `details`, so Enter and Space open it, a screen
 * reader says whether it is open, and a search in the page finds the words in
 * it. The words of the line must be true open and closed: "Details", never
 * "Show details".
 */
export function Fold({
  summary,
  open,
  className,
  children,
}: {
  summary: string;
  /** Opens it by itself, for something a person has to see. Leave it out to let the person decide. */
  open?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <details open={open} className={cn("group/fold", className)}>
      <summary className="fs-14 -ml-1 flex min-h-6 w-fit cursor-pointer list-none items-center gap-1 rounded-sm pr-1 font-medium text-muted-foreground transition-colors hover:text-foreground motion-reduce:transition-none pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
        <ChevronRight
          aria-hidden="true"
          className="size-4 shrink-0 transition-transform group-open/fold:rotate-90 motion-reduce:transition-none"
        />
        {summary}
      </summary>
      {children}
    </details>
  );
}

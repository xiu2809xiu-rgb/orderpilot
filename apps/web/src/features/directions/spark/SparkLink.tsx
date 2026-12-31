import type { ReactNode } from "react";
import { Link } from "react-router";
import { cn } from "@/lib/utils";
import { useSparkNavigated } from "./sparkNavigation";

/** Not a plain click: the person is opening a new tab or window, and the page here does not move. */
function isPlainClick(event: React.MouseEvent): boolean {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

interface SparkLinkProps {
  to: string;
  className?: string;
  children: ReactNode;
  title?: string;
  "aria-describedby"?: string;
}

/**
 * A link made from one of Spark's own sources. It is a real anchor, so a new
 * tab and the keyboard work as anywhere; a plain click also tells the panel
 * that the page is about to move.
 */
export function SparkLink({
  to,
  className,
  children,
  ...rest
}: SparkLinkProps) {
  const navigated = useSparkNavigated();
  return (
    <Link
      to={to}
      className={cn(className)}
      onClick={(event) => {
        if (isPlainClick(event) && !event.defaultPrevented) navigated();
      }}
      {...rest}
    >
      {children}
    </Link>
  );
}

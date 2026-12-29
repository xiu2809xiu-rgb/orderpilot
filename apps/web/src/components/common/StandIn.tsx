import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * A grey block as large as the words it stands for, in any language and at any
 * text size: they lie in it unseen, and no screen reader reads them. It is for
 * a part that is known while its place is not, such as a badge behind a count
 * that is still on its way.
 */
export function StandIn({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <Skeleton still aria-hidden="true" className={cn("w-fit", className)}>
      <div className="invisible">{children}</div>
    </Skeleton>
  );
}

import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * Grey blocks under one another, for something of more than one line that is on
 * its way. Each line says its own height and width in classes, so that what
 * comes stands where its block stood.
 */
export function BlockLines({
  lines,
  className,
}: {
  lines: readonly string[];
  className?: string;
}) {
  return (
    <div aria-hidden="true" className={cn("flex flex-col gap-1", className)}>
      {lines.map((line, index) => (
        <Skeleton key={index} still className={line} />
      ))}
    </div>
  );
}

import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * A grey block in the line of the words it stands for. A block alone has no
 * baseline, so a row whose parts stand on one (`align-items: baseline`) is
 * taller while it waits, and the words beside the block lie lower. The
 * zero-width space gives the box the line that the words will have.
 */
export function WordBlock({
  still = false,
  className,
}: {
  still?: boolean;
  /** Its width, and its height when it is not that of 14 or 16 px words. */
  className: string;
}) {
  return (
    <>
      {"\u200b"}
      <Skeleton
        still={still}
        aria-hidden="true"
        className={cn("inline-block h-4 align-middle", className)}
      />
    </>
  );
}

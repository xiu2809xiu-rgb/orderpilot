import { WordBlock } from "@/components/common/WordBlock";
import { AlertDescription } from "@/components/kit/Alert";

/** A line of a message whose words are on their way: a grey block keeps its place, so what stands under it stays. */
export function WaitingLine({ width }: { width: string }) {
  return (
    <AlertDescription>
      <div>
        <WordBlock still className={width} />
      </div>
    </AlertDescription>
  );
}

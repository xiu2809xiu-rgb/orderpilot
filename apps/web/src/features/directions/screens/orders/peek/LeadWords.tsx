import type { PeekLead } from "./peekLead";

/**
 * The panel's sentence, with the words that say how late the order is in red.
 * The words say it themselves, so colour is never the only sign of it.
 */
export function LeadWords({
  sentence,
  late,
}: Pick<PeekLead, "sentence" | "late">) {
  const at = late ? sentence.indexOf(late) : -1;
  if (!late || at < 0) return sentence;
  return (
    <>
      {sentence.slice(0, at)}
      <span className="text-destructive">{late}</span>
      {sentence.slice(at + late.length)}
    </>
  );
}

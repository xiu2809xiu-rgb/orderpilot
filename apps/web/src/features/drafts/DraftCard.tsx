import type { Draft } from "@orderpilot/shared";
import { useId } from "react";
import { CardHeading } from "./CardHeading";
import { DraftBody } from "./DraftBody";

/** One message, read. */
export function DraftCard({ draft }: { draft: Draft }) {
  const headingId = useId();
  return (
    <article
      aria-labelledby={headingId}
      className="space-y-s2 rounded-[var(--radius-control)] border p-s2"
    >
      <CardHeading draft={draft} id={headingId} />
      <DraftBody draft={draft} subjectId={`${headingId}-subject`} />
    </article>
  );
}

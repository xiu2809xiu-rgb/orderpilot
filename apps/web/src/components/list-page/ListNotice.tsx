import { TriangleAlert } from "lucide-react";
import type { RowsNotice } from "./types";

/**
 * What a person has to know about the rows before they read them, in one line
 * above the table. Its place is always there, also while it is empty: a screen
 * reader says only what changes in a region that it knows already.
 */
export function ListNotice({ notice }: { notice: RowsNotice | null }) {
  return (
    <div role="status" className={notice === null ? "sr-only" : "st-partial"}>
      {notice === null ? null : (
        <p key={notice.about} className="flex items-center gap-2">
          <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
          {notice.text}
        </p>
      )}
    </div>
  );
}

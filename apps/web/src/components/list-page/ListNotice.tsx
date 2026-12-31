import { TriangleAlert } from "lucide-react";

/**
 * What a person has to know about the rows before they read them, in one line
 * above the table. Its place is always there, also while it is empty: a screen
 * reader says only what changes in a region that it knows already.
 */
export function ListNotice({ text }: { text: string | null }) {
  return (
    <div role="status" className={text === null ? "sr-only" : "st-partial"}>
      {text === null ? null : (
        <p className="flex items-center gap-2">
          <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
          {text}
        </p>
      )}
    </div>
  );
}

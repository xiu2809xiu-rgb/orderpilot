import type { ReactNode } from "react";

/**
 * The paper on the left, and on the right what there is to decide about it.
 * On a wide screen the paper stays in view while the right side scrolls. It
 * stands right under the top bar: no progress card sticks over it here, as one
 * does in the scripted review, and `--review-bar` says so to what is brought
 * into view (upload.css). On a phone the one column is as wide as the screen
 * leaves it, and not as wide as the row of small pages in it.
 */
export function PaperColumns({
  paper,
  children,
}: {
  paper: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-1 items-start gap-6 [--review-bar:0px] lg:grid-cols-[minmax(0,1fr)_minmax(0,27rem)]">
      <div className="lg:sticky lg:top-3">{paper}</div>
      {children}
    </div>
  );
}

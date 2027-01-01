import type { ReactNode } from "react";
import "./pdf/pdf.css";

/**
 * The paper, and what there is to decide about it: beside each other where a
 * page that can be read has room there, and one under the other where it has
 * none, as on a phone. That is the room of the two themselves and not of the
 * window, which the side menu takes from (pdf.css). Beside it the paper stays in
 * view while the other side scrolls.
 */
export function PaperColumns({
  paper,
  children,
}: {
  paper: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="dx-paper-columns">
      <div className="dx-paper-grid">
        <div className="dx-paper-side">{paper}</div>
        {children}
      </div>
    </div>
  );
}

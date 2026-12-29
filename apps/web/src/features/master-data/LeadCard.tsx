import type { ReactNode } from "react";
import type { RecordLead } from "./recordLead";
import "./record.css";

/**
 * The first layer of a record's page: the one thing to know now, in large
 * text, and beside it one other figure. Late and low are said in words, so the
 * colour is never the only sign of them.
 */
export function LeadCard({
  lead,
  children,
}: {
  lead: RecordLead;
  /** The other figure, a `SideFigure`. On a narrow page it goes under the text. */
  children: ReactNode;
}) {
  return (
    <div className="rec-lead dx-card">
      <div className="rec-lead-words">
        <h2 className="rec-lead-big" data-tone={lead.tone}>
          {lead.sentence}
        </h2>
        {lead.note ? <p className="rec-lead-note">{lead.note}</p> : null}
      </div>
      {children}
    </div>
  );
}

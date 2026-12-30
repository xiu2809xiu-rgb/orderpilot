import { SheetDescription } from "@/components/ui/sheet";
import type { OrderRow } from "../orderRow";
import { LeadWords } from "./LeadWords";
import { PeekFacts } from "./PeekFacts";
import type { PeekLead } from "./peekLead";
import { PeekSteps } from "./PeekSteps";

/** One order in the side panel: what is wrong and who has it, where it is in its nine steps, and three facts. */
export function PeekOrder({ row, lead }: { row: OrderRow; lead: PeekLead }) {
  return (
    <div className="pk-order">
      <div>
        <SheetDescription className="pk-lead">
          <LeadWords sentence={lead.sentence} late={lead.late} />
        </SheetDescription>
        {lead.notes.map((note) => (
          <p key={note} className="pk-note fs-16 text-muted-foreground">
            {note}
          </p>
        ))}
      </div>
      <PeekSteps row={row} />
      <PeekFacts row={row} />
    </div>
  );
}

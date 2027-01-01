import type { DemoBadgeKind } from "@/components/common";
import { DocumentHead } from "./DocumentHead";
import { DocumentRecordStatePanel } from "./DocumentRecordStatePanel";
import "./document-form.css";
import { sheetClass } from "./sheetClass";
import type {
  DocumentRecordState,
  DocumentStatus,
  SectionTitles,
} from "./types";

interface DocumentStatePageProps {
  state: DocumentRecordState;
  /** Names the record, such as "Sales order SO-10001". */
  title: string;
  description?: string | undefined;
  back?: { to: string; label: string } | undefined;
  demo?: DemoBadgeKind | undefined;
  status?: DocumentStatus | undefined;
  sectionTitles?: SectionTitles | undefined;
  headingLevel?: 1 | 2 | undefined;
}

/**
 * A document's page while there is no form to draw: its head, and under it that
 * the record is on its way, failed, is refused or is not there. What the head
 * says beside the title waits for the record, unless the document starts here
 * (`fresh`) and it is known already.
 */
export function DocumentStatePage({
  state,
  title,
  description,
  back,
  demo,
  status,
  sectionTitles,
  headingLevel,
}: DocumentStatePageProps) {
  const fresh = state.kind === "loading" && state.fresh;
  return (
    <div className={sheetClass(headingLevel)}>
      <DocumentHead
        title={title}
        description={fresh ? description : undefined}
        back={back}
        demo={demo}
        status={fresh ? status : undefined}
        headingLevel={headingLevel}
      />
      <DocumentRecordStatePanel state={state} titles={sectionTitles} />
    </div>
  );
}

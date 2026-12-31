import { useTranslation } from "react-i18next";
import type { DocumentListRow, DocumentState } from "@orderpilot/shared";
import { StatusChip, type StatusFamily } from "@/components/common";
import { onlyReadByAi } from "./documentNames";

/**
 * Unsupported has no family on purpose: it is finished and asks nothing, and
 * "done" draws a double tick that reads as success.
 */
const STATE_FAMILY: Record<DocumentState, StatusFamily | undefined> = {
  uploaded: "draft",
  reading: "draft",
  needs_review: "waiting",
  confirmed: "ready",
  unsupported: undefined,
  failed: "blocked",
};

/** Where a document stands, and that the AI alone read what the row says, until a person has confirmed it. */
export function DocumentStanding({ row }: { row: DocumentListRow }) {
  const { t } = useTranslation("documents");
  const family = STATE_FAMILY[row.state];
  return (
    <span className="flex flex-col items-start gap-0.5 max-md:flex-row max-md:items-center max-md:gap-2">
      <StatusChip {...(family ? { family } : {})}>
        {t(`states.${row.state}`)}
      </StatusChip>
      {onlyReadByAi(row) ? (
        <span className="text-xs text-muted-foreground">{t("readByAi")}</span>
      ) : null}
    </span>
  );
}

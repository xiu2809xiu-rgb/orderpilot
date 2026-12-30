import type { Draft } from "@orderpilot/shared";
import { useTranslation } from "react-i18next";

/** To and Subject, as both the card and the send dialog show them. */
export function DraftAddress({ draft }: { draft: Draft }) {
  const { t } = useTranslation("drafts");
  return (
    <dl className="fs-14 grid gap-x-s2 sm:grid-cols-[max-content_minmax(0,1fr)] sm:gap-y-1">
      <dt className="text-muted-foreground">{t("field.to")}</dt>
      <dd className="[overflow-wrap:anywhere] max-sm:mb-1">
        {draft.recipient}
      </dd>
      <dt className="text-muted-foreground">{t("field.subject")}</dt>
      <dd className="font-medium [overflow-wrap:anywhere]">{draft.subject}</dd>
    </dl>
  );
}

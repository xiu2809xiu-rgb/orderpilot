import type { Draft } from "@orderpilot/shared";
import { useTranslation } from "react-i18next";
import { DraftBadges } from "./DraftBadges";

/** What the message is and where it stands. */
export function CardHeading({ draft, id }: { draft: Draft; id: string }) {
  const { t } = useTranslation("drafts");
  return (
    <div className="flex flex-wrap items-center gap-x-s2 gap-y-1">
      <h3 id={id} className="fs-14 font-semibold">
        {t(`kind.${draft.kind}`)}
      </h3>
      <DraftBadges draft={draft} />
    </div>
  );
}

import type { Draft } from "@orderpilot/shared";
import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import { DraftBadges } from "./DraftBadges";

/** What the message is and where it stands. The heading can take focus. */
export function CardHeading({
  draft,
  id,
  headingRef,
}: {
  draft: Draft;
  id: string;
  headingRef: Ref<HTMLHeadingElement>;
}) {
  const { t } = useTranslation("drafts");
  return (
    <div className="flex flex-wrap items-center gap-x-s2 gap-y-1">
      <h3
        id={id}
        ref={headingRef}
        tabIndex={-1}
        className="fs-14 rounded-sm font-semibold outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        {t(`kind.${draft.kind}`)}
      </h3>
      <DraftBadges draft={draft} />
    </div>
  );
}

import type { Draft } from "@orderpilot/shared";
import { Sparkles } from "lucide-react";
import { useTranslation } from "react-i18next";
import { DemoBadge } from "@/components/common/DemoBadge";
import { StatusBadge } from "@/components/common/StatusBadge";
import { StatusChip } from "@/components/common/StatusChip";
import { Badge } from "@/components/kit/Badge";

/**
 * Who wrote it and where it stands, in words. An AI draft nobody has sent says
 * "Requires approval"; a person's says only that it was not sent.
 */
export function DraftBadges({ draft }: { draft: Draft }) {
  const { t } = useTranslation("drafts");
  const { t: tc } = useTranslation("components");
  const open = draft.status === "DRAFT";
  return (
    <span className="flex flex-wrap items-center gap-1">
      {draft.origin === "AI" ? (
        <Badge variant="info" radius="full">
          <Sparkles aria-hidden="true" />
          {t("badge.ai")}
        </Badge>
      ) : null}
      {draft.ai?.mock === true ? <DemoBadge kind="mockAi" /> : null}
      {draft.ai && !draft.ai.mock ? (
        <Badge variant="outline" radius="full">
          {draft.ai.model}
        </Badge>
      ) : null}
      {open && draft.origin === "AI" ? (
        <StatusBadge tone="warning">
          {tc("confidence.requiresApproval")}
        </StatusBadge>
      ) : null}
      {open && draft.origin === "PERSON" ? (
        <StatusChip family="draft">{t("badge.notSent")}</StatusChip>
      ) : null}
      {draft.status === "SENT" ? (
        <StatusBadge tone="success">{t("badge.sent")}</StatusBadge>
      ) : null}
      {draft.status === "DISCARDED" ? (
        <StatusChip family="done">{t("badge.discarded")}</StatusChip>
      ) : null}
    </span>
  );
}

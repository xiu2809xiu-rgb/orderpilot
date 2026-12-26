import type { Draft } from "@orderpilot/shared";
import { useTranslation } from "react-i18next";
import { formatDayTime } from "@/lib/format";

/** Who did each thing to the message, and when. */
export function DraftHistory({ draft }: { draft: Draft }) {
  const { t } = useTranslation("drafts");
  const line = (key: string, name: string | null, at: string) => (
    <p>
      {t(`who.${key}`, {
        who: name ?? t("who.gone"),
        when: formatDayTime(at),
      })}
    </p>
  );
  return (
    <div className="fs-14 space-y-1 text-muted-foreground">
      {line(
        draft.origin === "AI" ? "askedAi" : "drafted",
        draft.draftedByName,
        draft.draftedAt,
      )}
      {draft.editedAt === null
        ? null
        : line("edited", draft.editedByName, draft.editedAt)}
      {draft.sentAt === null ? null : (
        <>
          {line("sent", draft.sentByName, draft.sentAt)}
          <p>{t("who.sentWhere")}</p>
        </>
      )}
      {draft.discardedAt === null
        ? null
        : line("discarded", draft.discardedByName, draft.discardedAt)}
      {draft.discardReason === null ? null : (
        <p className="[overflow-wrap:anywhere]">
          {t("who.reason", { reason: draft.discardReason })}
        </p>
      )}
    </div>
  );
}

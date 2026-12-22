import { useTranslation } from "react-i18next";
import { formatDayTime } from "@/lib/format";
import { useSessionStore } from "@/stores/session";
import type { Classification } from "./reviewTypes";

/**
 * What stands against the type, in words: who decided it and when (with what
 * the AI read kept beside a change), or that nobody has; the reasons while the
 * AI is unsure; who read it; and the fields reader's doubt that it is a PO.
 */
export function TypeCardState({
  classification,
  notAPo,
}: {
  classification: Classification;
  notAPo: boolean;
}) {
  const { t } = useTranslation("directions-intake");
  const me = useSessionStore((state) => state.session?.user.id);
  const who = (id: string) =>
    t(id === me ? "type.card.you" : "type.card.other");
  const { decision } = classification;
  return (
    <>
      {decision ? (
        <p className="fs-14 text-foreground">
          {decision.type === classification.type
            ? t("type.card.confirmed", {
                who: who(decision.decidedById),
                time: formatDayTime(decision.decidedAt),
              })
            : t("type.card.changed", {
                type: t(`type.names.${decision.type}`),
                who: who(decision.decidedById),
                time: formatDayTime(decision.decidedAt),
                draft: t(`type.names.${classification.type}`),
                percent: `${String(Math.round(classification.confidence * 100))}%`,
              })}
        </p>
      ) : classification.uncertain ? null : (
        <p className="fs-14 text-muted-foreground">
          {t("type.card.notConfirmed")}
        </p>
      )}
      {classification.uncertain && classification.reasons.length > 0 ? (
        <ul className="fs-14 flex flex-col gap-0.5 text-muted-foreground">
          {classification.reasons.map((reason) => (
            <li key={reason}>{t(`found.reasons.${reason}`)}</li>
          ))}
        </ul>
      ) : null}
      <p className="fs-14 text-muted-foreground">
        {classification.reader.mock
          ? t("type.card.readerMock")
          : t("type.card.readerModel", {
              model: classification.reader.model,
              version: classification.reader.promptVersion,
            })}
      </p>
      {notAPo ? (
        <p className="fs-14 text-foreground">{t("type.card.notAPo")}</p>
      ) : null}
    </>
  );
}

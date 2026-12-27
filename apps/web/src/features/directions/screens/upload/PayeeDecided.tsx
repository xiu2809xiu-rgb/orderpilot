import { useTranslation } from "react-i18next";
import { MaskedValue } from "@/components/common/MaskedValue";
import { StatusBadge, type StatusTone } from "@/components/common/StatusBadge";
import { formatDayTime } from "@/lib/format";
import { useSessionStore } from "@/stores/session";
import type { Payee } from "./payeeState";
import { CHECK_KEY, checkWords } from "./payeeWords";

const TONES: Readonly<
  Record<NonNullable<Payee["check"]>["outcome"], StatusTone>
> = { match: "success", differs: "warning", "no-details": "neutral" };

/**
 * What a person answered: who gets paid, who said so and when, and for a vendor
 * how the paper's bank details compare with the ones on record, and what
 * follows from that. The details themselves stay hidden by role.
 */
export function PayeeDecided({
  payee,
  confirmed,
}: {
  payee: Payee;
  /** The document is confirmed, so what a difference leads to has happened already. */
  confirmed: boolean;
}) {
  const { t } = useTranslation("directions-intake");
  const me = useSessionStore((state) => state.session?.user.id);
  const { decision, check, openHolds } = payee;
  if (decision === null) return null;
  const { vendorNo, vendorName } = decision;
  return (
    <>
      <p className="fs-16 font-medium">
        {vendorName ?? t("payee.spectra")}{" "}
        {vendorNo === null ? null : (
          <code className="fs-14 font-mono text-muted-foreground">
            {vendorNo}
          </code>
        )}
      </p>
      <p className="fs-14 text-foreground">
        {vendorNo === null ? `${t("payee.oursDecided")} ` : ""}
        {t("payee.decidedBy", {
          who: t(
            decision.decidedById === me ? "type.card.you" : "type.card.other",
          ),
          time: formatDayTime(decision.decidedAt),
        })}
      </p>
      {vendorNo === null ? null : (
        <dl className="fs-14 flex w-full flex-col gap-1">
          {payee.details.map(({ key, given, page, value }) => (
            <div
              key={key}
              className="flex flex-wrap items-center gap-x-2 gap-y-0.5"
            >
              <dt className="w-32 text-muted-foreground">
                {t(`payee.details.names.${key}`)}
              </dt>
              <dd className="flex flex-wrap items-center gap-x-2">
                {value ? (
                  <MaskedValue
                    masked={value.masked}
                    value={value.value ?? undefined}
                    reason={value.reason ?? undefined}
                  />
                ) : null}
                <span>
                  {given === null
                    ? null
                    : t(`payee.details.given.${given}`, { page })}
                </span>
              </dd>
            </div>
          ))}
        </dl>
      )}
      {check === null ? null : (
        <div className="flex flex-col items-start gap-1">
          <StatusBadge tone={TONES[check.outcome]}>
            {t(`payee.check.${CHECK_KEY[check.outcome]}.badge`)}
          </StatusBadge>
          <p className="fs-14 text-foreground">
            {checkWords(check, t)}
            {check.outcome === "differs" && !confirmed
              ? ` ${t("payee.check.differs.next")}`
              : ""}
          </p>
        </div>
      )}
      {openHolds > 0 ? (
        <div className="flex flex-col items-start gap-1">
          <StatusBadge tone="danger">{t("payee.hold.badge")}</StatusBadge>
          <p className="fs-14 text-foreground">{t("payee.hold.text")}</p>
        </div>
      ) : null}
    </>
  );
}

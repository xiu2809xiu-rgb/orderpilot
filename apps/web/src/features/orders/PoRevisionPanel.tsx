import { useEffect, useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { countsText } from "@/features/directions/screens/order/versions/differenceText";
import { PoDifferences } from "@/features/directions/screens/order/versions/PoDifferences";
import { formatDay } from "@/lib/format";
import type { ExistingOrder } from "./useExistingOrder";
import { FailureAlert } from "./FailureAlert";
import { KeepHeader } from "./KeepHeader";
import { RevisionButtons } from "./RevisionButtons";
import { headerDiffers, type RevisionPhase } from "./revisionRun";

/**
 * The inline panel of a revised PO: what it would change in the order, and the
 * one button that confirms it. It sits above the form's own fields and takes
 * focus on its heading, not on Confirm, so Enter never confirms by habit.
 * Nothing is saved until Confirm, and Escape inside the panel does what its
 * other button does, except while a confirmation is sent. Under the notice of a
 * repeated PO number the panel also says what the order holds now, and asks
 * about the dates a new form starts with. Somebody who came to revise the order
 * typed over its own values: they are told only what is news to them, such as a
 * PO version that was confirmed since.
 */
export function PoRevisionPanel({
  orderNo,
  existing,
  phase,
  revises,
  describesAnew,
  kept,
  onClose,
  onConfirm,
  onCompareAgain,
  onKeepHeader,
}: {
  orderNo: string;
  existing: ExistingOrder | null;
  phase: RevisionPhase;
  /** The PO version that the person came to revise; null under a repeated PO number. */
  revises: number | null;
  /** The PO also changes a description, which the differences do not show. */
  describesAnew: boolean;
  /** The header values were just set to the stored order's. */
  kept: boolean;
  onClose: () => void;
  onConfirm: () => void;
  onCompareAgain: () => void;
  onKeepHeader: () => void;
}) {
  const { t } = useTranslation("orders");
  const { t: td } = useTranslation("directions-orders");
  const titleId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  // Compare again, Try again and Keep leave the screen while the new preview
  // loads, so focus moves to the heading first and is not lost with the button.
  const holdFocus = (action: () => void) => () => {
    heading.current?.focus();
    action();
  };
  const asked = revises !== null;
  const data = "data" in phase ? phase.data : null;
  const next = data?.toPoVersionNo ?? null;
  const current = data?.fromPoVersionNo ?? null;
  const submitted = existing?.kind === "submitted" ? existing : null;
  const failure =
    phase.kind === "ready"
      ? phase.failure
      : phase.kind === "previewFailed"
        ? phase.failure
        : null;
  const zeroTotal =
    data !== null && !data.total.masked && Number(data.total.to) === 0;
  let title = t("form.revision.loading");
  if (phase.kind === "previewFailed")
    title = t("form.revision.previewFailedTitle");
  else if (phase.kind === "identical") {
    title = t("form.revision.titleIdentical", { current });
  } else if (data) {
    title = t(asked ? "form.revision.titleAsked" : "form.revision.title", {
      next,
      orderNo,
    });
  }
  return (
    // Escape closes the panel from any control in it; the buttons are the way for a
    // keyboard or screen reader user who does not know the key.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <section
      aria-labelledby={titleId}
      aria-busy={phase.kind === "loading"}
      className="space-y-s2 rounded-md border px-s3 py-s3"
      onKeyDown={(event) => {
        if (event.key === "Escape" && phase.kind !== "confirming") {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <h2
        id={titleId}
        ref={heading}
        tabIndex={-1}
        className="text-base font-semibold outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        {title}
      </h2>
      {submitted && !(asked && submitted.stage) ? (
        <p className="max-w-[70ch] text-sm text-muted-foreground">
          {asked
            ? null
            : `${t("form.revision.facts", {
                orderNo,
                orderDate: submitted.orderDate
                  ? formatDay(submitted.orderDate)
                  : "",
                count: submitted.lineCount,
                current: submitted.current,
              })} `}
          {submitted.stage
            ? t("form.revision.stage", { stage: submitted.stage })
            : t("form.revision.noStage")}
        </p>
      ) : null}
      {data && phase.kind !== "identical" ? (
        <>
          <p className="max-w-[70ch] text-sm">
            {revises !== null && data.fromPoVersionNo > revises
              ? `${t("form.revision.movedOn", { current })} `
              : null}
            {t(asked ? "form.revision.introAsked" : "form.revision.intro", {
              current,
            })}
          </p>
          {!asked && headerDiffers(data) ? (
            <KeepHeader
              busy={phase.kind === "confirming"}
              onKeep={holdFocus(onKeepHeader)}
            />
          ) : null}
          <PoDifferences
            differences={data}
            currency={existing?.currency ?? "USD"}
            compact
            liveCounts={false}
          />
          {describesAnew ? (
            <p className="max-w-[70ch] text-sm">
              {t("form.revision.descriptions")}
            </p>
          ) : null}
          {zeroTotal ? (
            <p className="text-sm font-medium text-destructive">
              {t("form.revision.zeroTotal")}
            </p>
          ) : null}
          {/* Where a confirmation takes the order, which a refused one did not. */}
          {failure ? null : (
            <p className="max-w-[70ch] text-sm text-muted-foreground">
              {t(
                submitted?.stage
                  ? "form.revision.backToStock"
                  : "form.revision.consequence",
                { current },
              )}
            </p>
          )}
        </>
      ) : null}
      {phase.kind === "identical" ? (
        <p className="max-w-[70ch] text-sm">
          {t("form.revision.identical", { current })}
        </p>
      ) : null}
      {phase.kind === "loading" ? (
        <p role="status" className="sr-only">
          {t("form.revision.loading")}
        </p>
      ) : null}
      {failure ? (
        <FailureAlert
          failure={failure}
          next={next}
          preview={phase.kind === "previewFailed"}
        />
      ) : null}
      <RevisionButtons
        orderNo={orderNo}
        phase={phase}
        next={next}
        closeLabel={t(
          asked ? "form.revision.keepEditing" : "form.revision.notRevision",
        )}
        onClose={onClose}
        onConfirm={onConfirm}
        onCompareAgain={holdFocus(onCompareAgain)}
      />
      <p role="status" className="sr-only">
        {phase.kind === "ready" && phase.failure === null && data
          ? t("form.revision.ready", {
              counts: countsText(td, data),
            })
          : ""}
      </p>
      <p role="status" className="text-sm text-muted-foreground">
        {kept ? t("form.revision.keptHeader") : ""}
      </p>
    </section>
  );
}

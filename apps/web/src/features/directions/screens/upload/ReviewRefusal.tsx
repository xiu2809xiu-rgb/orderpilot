import { useTranslation } from "react-i18next";
import { ApiError } from "@/lib/api/errors";
import { describeError } from "@/lib/errors";
import type { FoundField } from "./foundFields";
import type { Refusal } from "./refusalCode";
import { labelOf, midSentence } from "./reviewState";

/** How many fields a refusal names before it says how many more. */
const NAMED = 4;

/**
 * Says in words why a decision was refused. The words are chosen by the code
 * the server gave, never by the server's own message, and a fault with no code
 * (the network, a 5xx) is the app's usual error text with its trace id. It is
 * an alert, so it is read out when it appears, and `id` ties it to the control
 * that was refused.
 */
export function ReviewRefusal({
  refusal,
  fields,
  warnings,
  id,
}: {
  refusal: Refusal;
  fields: readonly FoundField[];
  warnings: readonly string[];
  id: string;
}) {
  const { t } = useTranslation("directions-intake");
  const { t: tc } = useTranslation("common");
  const { code } = refusal;
  if (code === null) {
    // A 404 on a decision is an upload that was deleted meanwhile (ADR 0090).
    if (refusal.error instanceof ApiError && refusal.error.status === 404) {
      return (
        <p id={id} role="alert" className="fs-14 text-destructive">
          {t("found.refusal.removed")}
        </p>
      );
    }
    const { message, traceId } = describeError(refusal.error, tc);
    return (
      <p id={id} role="alert" className="fs-14 text-destructive">
        {t("found.refusal.other")} {message}
        {traceId ? (
          <>
            {" "}
            {tc("errors.traceId")} <code data-numeric>{traceId}</code>
          </>
        ) : null}
      </p>
    );
  }
  return (
    <p id={id} role="alert" className="fs-14 text-destructive">
      {code === "fields_left"
        ? t("found.refusal.fields_left", { list: leftList(refusal, fields, t) })
        : code === "warning_blocks_confirm"
          ? t("found.refusal.warning_blocks_confirm", {
              warning: warningWords(warnings, t),
            })
          : code === "stale" && refusal.scope !== "field"
            ? t("found.refusal.staleDocument")
            : t(`found.refusal.${code}`)}
    </p>
  );
}

type T = ReturnType<typeof useTranslation>["t"];

function leftList(
  refusal: Refusal,
  fields: readonly FoundField[],
  t: T,
): string {
  const names = refusal.paths.map((path) => {
    const field = fields.find((candidate) => candidate.id === path);
    return field
      ? midSentence(labelOf(field, t))
      : t("found.refusal.noLineLeft");
  });
  const shown = names.slice(0, NAMED).join("; ");
  return names.length > NAMED
    ? t("found.progress.more", { list: shown, count: names.length - NAMED })
    : shown;
}

function warningWords(warnings: readonly string[], t: T): string {
  const blocking = warnings.filter(
    (warning) => warning === "not_a_po" || warning === "more_than_one_currency",
  );
  return blocking
    .map((warning) => t(`found.warnings.${warning}`))
    .join(" ")
    .replace(/\.$/, "");
}

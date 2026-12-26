import { useTranslation } from "react-i18next";
import { ConfidenceBadge } from "@/components/common/ConfidenceBadge";
import { StatusBadge } from "@/components/common/StatusBadge";
import type { Classification } from "./reviewTypes";

/**
 * The badge under the type the card shows. While that type is the AI's, it
 * carries the AI's confidence and "Requires approval" until a person decides.
 * Once a person changes the type, the AI's score belongs to a type no longer
 * shown, so the badge says only that a person approved it; the sentence under
 * it names what the AI read and how sure it was (#637).
 */
export function TypeCardBadge({
  classification,
}: {
  classification: Classification;
}) {
  const { t } = useTranslation("components");
  const { decision } = classification;
  if (decision !== null && decision.type !== classification.type) {
    return <StatusBadge tone="success">{t("confidence.approved")}</StatusBadge>;
  }
  return (
    <ConfidenceBadge
      confidence={classification.confidence}
      approved={decision !== null}
    />
  );
}

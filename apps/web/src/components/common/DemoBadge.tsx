import { FlaskConical } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";

const MIDDLE_DOT = String.fromCodePoint(0xb7);

export type DemoBadgeKind =
  "mock" | "mockAi" | "mockBusinessCentral" | "synthetic";

const KEYS = {
  mock: ["badges.mock", "badges.mockHint"],
  mockAi: ["badges.mockAi", "badges.mockAiHint"],
  mockBusinessCentral: ["badges.mockNavision", "badges.mockNavisionHint"],
  synthetic: ["badges.synthetic", "badges.syntheticHint"],
} as const;

/**
 * "Mock", "Mock AI", "Mock Business Central" or "Synthetic demo data": the labels that stop a demo
 * being mistaken for the real thing. The hint is a tooltip. A page that has two of them
 * passes the second as `also`, and both words sit in one pill, each in its own element: a
 * narrow screen wraps the pill's words rather than cutting one off.
 */
export function DemoBadge({
  kind,
  also,
}: {
  kind: DemoBadgeKind;
  also?: DemoBadgeKind | undefined;
}) {
  const { t } = useTranslation("components");
  const [label, hint] = KEYS[kind];
  if (!also) {
    return (
      <Badge variant="outline" title={t(hint)} data-kind={kind}>
        <FlaskConical aria-hidden="true" />
        {t(label)}
      </Badge>
    );
  }
  const [alsoLabel, alsoHint] = KEYS[also];
  return (
    <Badge
      variant="outline"
      role="group"
      aria-label={`${t(label)}, ${t(alsoLabel)}`}
      title={`${t(hint)} ${t(alsoHint)}`}
      data-kind={kind}
      data-also={also}
      className="flex-wrap justify-start rounded-xl whitespace-normal"
    >
      <FlaskConical aria-hidden="true" />
      <span>{t(label)}</span>
      <span aria-hidden="true">{MIDDLE_DOT}</span>
      <span>{t(alsoLabel)}</span>
    </Badge>
  );
}

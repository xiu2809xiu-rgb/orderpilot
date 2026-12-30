import type { SeedPossibleMatch } from "@orderpilot/shared";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/kit/Badge";

/**
 * The look-alikes of one row: records with a similar name and another number.
 * Each says "Possible" in words and carries its own number, so none can be read
 * as the match; colour is never the only signal. An entry with the matched
 * number is dropped here too, as the server already does: a second guard.
 */
export function PossibleMatches({
  possible,
  matchedNo,
}: {
  possible: readonly SeedPossibleMatch[];
  matchedNo: string | null;
}) {
  const { t } = useTranslation("directions-orders");
  const shown = possible.filter((entry) => entry.no !== matchedNo);
  if (shown.length === 0) {
    return (
      <span className="text-muted-foreground">{t("order.matches.none")}</span>
    );
  }
  return (
    <ul className="od-possible-list">
      {shown.map((entry) => (
        <li key={entry.no} className="od-possible">
          <Badge variant="outline" size="sm">
            {t("order.matches.possibleTag")}
          </Badge>{" "}
          <span className="numeral font-mono">{entry.no}</span>{" "}
          <span>{entry.name}</span>{" "}
          <span className="text-muted-foreground">
            {t(`order.matches.basis.${entry.basis}`)}
          </span>
        </li>
      ))}
    </ul>
  );
}

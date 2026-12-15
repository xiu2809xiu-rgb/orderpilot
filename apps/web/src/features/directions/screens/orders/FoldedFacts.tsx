import { useTranslation } from "react-i18next";
import { formatDay } from "@/lib/format";
import { Amount } from "./Amount";
import { heldAtOf, heldAtWords } from "./heldAt";
import { DocsCell } from "./OrderFigures";
import { isUntracked, type OrderRow } from "./orderRow";

/**
 * The facts of the columns this window has no room for, written under the
 * order's number in the column's own order: the PO number, the team that holds
 * the order, the ship date, the value and the documents. The value is the same
 * masked-or-shown amount as its column, so a role that may not see prices does
 * not see one here either. The documents fact reads as not yet read, not a
 * false "No issues", on the same terms as the column it stands in for
 * (orderColumns.tsx's `answered`).
 */
export function FoldedFacts({
  row,
  ids,
  roleLabel,
  trackerMissing = false,
}: {
  row: OrderRow;
  ids: readonly string[];
  roleLabel: (role: NonNullable<OrderRow["ownerRole"]>) => string;
  trackerMissing?: boolean;
}) {
  const { t } = useTranslation("directions-orders");
  if (ids.length === 0) return null;
  return (
    <span className="od-folded fs-12 text-muted-foreground">
      {ids.map((id) => {
        switch (id) {
          case "externalDocumentNo":
            return (
              <span key={id} className="numeral">
                <span className="sr-only">{t("cells.poFact")} </span>
                {row.externalDocumentNo}
              </span>
            );
          case "heldAt": {
            // Team is said as "Held at <team>"; every other word the
            // dedicated column would show (HeldAtCell.tsx: Nobody, Done) is
            // said plain, the same word, so a submitted order nobody holds
            // is never left with no fact at all under its number. "Not set"
            // (a draft, a void order) says nothing here either: there is no
            // fact worth folding in.
            const held = heldAtOf(row);
            if (held.kind === "notSet") return null;
            const words = heldAtWords(held, t, roleLabel);
            return (
              <span key={id}>
                {held.kind === "team"
                  ? t("cells.heldAtFact", { team: words })
                  : words}
              </span>
            );
          }
          case "shipmentDate":
            return row.shipmentDate ? (
              <span key={id}>
                {t("cells.shipFact", { date: formatDay(row.shipmentDate) })}
              </span>
            ) : null;
          case "amount":
            return (
              <Amount key={id} field={row.amount} currency={row.currencyCode} />
            );
          case "docs":
            return (
              <DocsCell
                key={id}
                row={row}
                answered={!trackerMissing && !isUntracked(row)}
              />
            );
          default:
            return null;
        }
      })}
    </span>
  );
}

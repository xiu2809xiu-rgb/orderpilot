import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import type { OrderSeed } from "./seededOrderValues";
import { pickItem, useRowOf } from "./seededPicks";
import type { OrderForm } from "./orderFormValues";

type SeedLine = OrderSeed["lines"][number];

/**
 * One line of the PO as printed, beside what it matched in Business Central:
 * the item and the identifier it matched on, or the items that might be it,
 * each with a button that sets this line's item. Each problem is said in words,
 * and a price or quantity that was not an exact figure is left empty for the
 * person to type: nothing is ever rounded.
 */
export function PoLineMatch({
  form,
  line,
  lineId,
  locked,
}: {
  form: OrderForm;
  line: SeedLine;
  lineId: string;
  locked: boolean;
}) {
  const { t } = useTranslation("orders");
  const { row, itemNo: current } = useRowOf(form, lineId);
  const number = line.lineIndex + 1;
  const { item } = line;
  const notPrinted = t("fromPo.lines.notPrinted");
  return (
    <li className="space-y-1 border-t pt-s1 text-sm first:border-t-0 first:pt-0">
      <p className="font-medium">
        {t("fromPo.lines.printed", {
          line: number,
          part: line.partNumber ?? item.printedNo ?? "",
          description: line.description ?? item.printedName ?? "",
        })}
      </p>
      <p className="text-muted-foreground tabular-nums">
        {t("fromPo.lines.figures", {
          quantity: line.printedQuantity ?? notPrinted,
          price: line.printedUnitPrice ?? notPrinted,
        })}
      </p>
      {item.matchedNo !== null ? (
        <p>
          {t("fromPo.lines.matched", {
            no: item.matchedNo,
            name: item.matchedName ?? "",
            on: item.matchedOn ? t(`fromPo.matchedOn.${item.matchedOn}`) : "",
          })}
        </p>
      ) : item.possibleMatches.length === 0 ? (
        <p className="text-muted-foreground">{t("fromPo.lines.none")}</p>
      ) : row < 0 ? (
        // A removed line has no row to write into, so it offers nothing.
        <p className="text-muted-foreground">{t("fromPo.lines.removed")}</p>
      ) : (
        <>
          <p className="text-muted-foreground">{t("fromPo.lines.possible")}</p>
          <ul className="space-y-1">
            {item.possibleMatches.map((match) => {
              const isChosen = current === match.no;
              return (
                <li
                  key={match.no}
                  className="flex flex-wrap items-center gap-s2"
                >
                  <span className="min-w-0 flex-1 basis-48">
                    <code className="font-mono">{match.no}</code> {match.name}{" "}
                    <span className="text-muted-foreground">
                      {t("fromPo.basisNote", {
                        basis: t(`fromPo.basis.${match.basis}`),
                      })}
                    </span>
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={locked}
                    // Not `disabled`: that would drop the keyboard focus the press has.
                    aria-disabled={isChosen ? "true" : undefined}
                    aria-label={t(
                      isChosen
                        ? "fromPo.lines.chosenLabel"
                        : "fromPo.lines.useLabel",
                      { no: match.no, name: match.name, line: number },
                    )}
                    className="pointer-coarse:h-11"
                    onClick={() => {
                      if (isChosen) return;
                      pickItem(form, row, {
                        number: match.no,
                        name: match.name,
                      });
                    }}
                  >
                    {t(isChosen ? "fromPo.chosen" : "fromPo.use")}
                  </Button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {line.problems.length > 0 ? (
        <ul className="list-disc pl-4 text-destructive">
          {line.problems.map((problem) => (
            <li key={problem}>{t(`fromPo.problems.line.${problem}`)}</li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

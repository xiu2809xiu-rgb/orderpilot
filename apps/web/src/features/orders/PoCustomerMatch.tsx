import { useTranslation } from "react-i18next";
import { useWatch } from "react-hook-form";
import { Button } from "@/components/ui/button";
import type { OrderSeed } from "./seededOrderValues";
import { pickCustomer } from "./seededPicks";
import type { OrderForm } from "./orderFormValues";

/**
 * The customer on the PO: matched on its Business Central number, or the
 * customers whose names look like it, each with a button that fills the
 * field. A name is never a key, so nothing here is chosen for the person.
 */
export function PoCustomerMatch({
  form,
  customer,
  locked,
}: {
  form: OrderForm;
  customer: OrderSeed["customer"];
  locked: boolean;
}) {
  const { t } = useTranslation("orders");
  const chosen = useWatch({ control: form.control, name: "customer" });
  const printed = customer.printedName ?? customer.printedNo;
  return (
    <div className="space-y-s1">
      <h3 className="text-sm font-medium">{t("fromPo.customer.title")}</h3>
      {printed ? (
        <p className="text-sm text-muted-foreground">
          {t("fromPo.customer.printed", { printed })}
        </p>
      ) : null}
      {customer.matchedNo !== null ? (
        <p className="text-sm">
          {t("fromPo.customer.matched", {
            no: customer.matchedNo,
            name: customer.matchedName ?? "",
          })}
        </p>
      ) : customer.possibleMatches.length === 0 ? (
        <p className="measure text-sm text-muted-foreground">
          {t("fromPo.customer.none")}
        </p>
      ) : (
        <>
          <p className="measure text-sm text-muted-foreground">
            {t("fromPo.customer.possible")}
          </p>
          <ul className="space-y-s1">
            {customer.possibleMatches.map((match) => {
              const isChosen = chosen?.number === match.no;
              return (
                <li
                  key={match.no}
                  className="flex flex-wrap items-center gap-s2 text-sm"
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
                        ? "fromPo.customer.chosenLabel"
                        : "fromPo.customer.useLabel",
                      { no: match.no, name: match.name },
                    )}
                    className="pointer-coarse:h-11"
                    onClick={() => {
                      if (isChosen) return;
                      pickCustomer(form, {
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
    </div>
  );
}

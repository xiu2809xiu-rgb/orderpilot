import { useQuery } from "@tanstack/react-query";
import { useWatch, type UseFormReturn } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { LookupField } from "@/components/form";
import { Button } from "@/components/ui/button";
import { searchVendors } from "@/features/orders/orderSearches";
import type { PayeeFormSent, PayeeFormValues } from "./payeeForm";

/** More names than this are a list to search, not a suggestion. */
const OFFERED = 3;

/**
 * The vendor, picked by its number. The name the page prints is shown beside
 * the vendors whose names are like it, each with a button that fills the field.
 * A name is never a key, so nothing here is chosen for the person.
 */
export function PayeeVendorField({
  form,
  printedName,
}: {
  form: UseFormReturn<PayeeFormValues, unknown, PayeeFormSent>;
  printedName: string | null;
}) {
  const { t } = useTranslation("directions-intake");
  const chosen = useWatch({ control: form.control, name: "vendor" });
  // A failed ask offers nothing: the field below still finds every vendor.
  const like = useQuery({
    queryKey: ["payee-vendors-like", printedName],
    queryFn: ({ signal }) => searchVendors(printedName ?? "", signal),
    enabled: printedName !== null,
    retry: false,
  });
  const offered = (like.data ?? []).slice(0, OFFERED);
  return (
    <div className="flex flex-col gap-3">
      {printedName === null ? null : (
        <p className="fs-14">
          {t("payee.form.printed", { name: printedName })}
        </p>
      )}
      {offered.length === 0 ? null : (
        <div className="flex flex-col gap-2">
          <p className="fs-14 text-muted-foreground">{t("payee.form.like")}</p>
          <ul className="flex flex-col gap-2">
            {offered.map(({ number, name }) => {
              const isChosen = chosen?.number === number;
              return (
                <li
                  key={number}
                  className="fs-14 flex flex-wrap items-center gap-2"
                >
                  <span className="min-w-0 flex-1 basis-40">
                    <code className="font-mono">{number}</code> {name}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    // Not `disabled`: that would drop the keyboard focus the press has.
                    aria-disabled={isChosen ? "true" : undefined}
                    aria-label={t(
                      isChosen
                        ? "payee.form.chosenLabel"
                        : "payee.form.useLabel",
                      { number, name },
                    )}
                    onClick={() => {
                      if (isChosen) return;
                      form.setValue(
                        "vendor",
                        { number, name },
                        { shouldDirty: true, shouldValidate: true },
                      );
                    }}
                    className="pointer-coarse:h-11"
                  >
                    {t(isChosen ? "payee.form.chosen" : "payee.form.use")}
                  </Button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <LookupField
        control={form.control}
        name="vendor"
        label={t("payee.form.vendor")}
        required
        search={searchVendors}
      />
    </div>
  );
}

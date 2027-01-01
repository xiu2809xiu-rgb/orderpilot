import { Info } from "lucide-react";
import { useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import type { OrderForm } from "./orderFormValues";

/**
 * Above the form of a revised PO when what a person typed came back over a PO
 * version that somebody else has confirmed since. It watches the form itself: a
 * draft comes back before the document around it could hear of that.
 */
export function TypedOver({
  form,
  current,
}: {
  form: OrderForm;
  current: number;
}) {
  const { t } = useTranslation("orders");
  const typedOver = useWatch({ control: form.control, name: "version" });
  if (typedOver === null || typedOver >= current) return null;
  return (
    <div
      role="status"
      className="flex items-start gap-s2 rounded-md border px-s2 py-s2 text-sm"
    >
      <Info
        className="mt-0.5 size-4 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
      <p className="max-w-[70ch] min-w-0 flex-1">
        {t("revise.typedOver", { current })}
      </p>
    </div>
  );
}

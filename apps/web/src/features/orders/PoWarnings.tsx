import { TriangleAlert } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Checkbox } from "@/components/ui/checkbox";
import type { SeededOrder } from "./useSeededOrder";

/**
 * The warnings the document held when it was confirmed, and the one box that
 * says the person checked the lines against the PO. The warnings do not stop
 * the order, but a person looks at them, and the server asks for the box.
 */
export function PoWarnings({ seeded }: { seeded: SeededOrder }) {
  const { t } = useTranslation("orders");
  const boxId = useId();
  const messageId = useId();
  const { warnings } = seeded.seed.document;
  if (warnings.length === 0) return null;
  return (
    <div className="space-y-s1">
      <h3 className="flex items-center gap-1.5 text-sm font-medium">
        <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
        {t("fromPo.warnings.title")}
      </h3>
      <ul className="list-disc pl-4 text-sm">
        {warnings.map((warning) => (
          <li key={warning}>{t(`fromPo.warnings.${warning}`)}</li>
        ))}
      </ul>
      <div className="flex min-h-8 items-center gap-2 pointer-coarse:min-h-11">
        <Checkbox
          id={boxId}
          checked={seeded.checked}
          onCheckedChange={(next) => {
            seeded.setChecked(next === true);
          }}
          aria-invalid={seeded.checkRefused ? true : undefined}
          aria-describedby={seeded.checkRefused ? messageId : undefined}
          className="relative pointer-coarse:size-6 after:absolute after:-inset-2.5 after:content-['']"
        />
        <label htmlFor={boxId} className="text-sm">
          {t("fromPo.warnings.checkbox")}
        </label>
      </div>
      {seeded.checkRefused ? (
        <p id={messageId} className="text-sm text-destructive">
          {t("fromPo.refusal.warnings_not_checked")}
        </p>
      ) : null}
    </div>
  );
}

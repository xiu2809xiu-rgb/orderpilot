import { FlaskConical, TriangleAlert } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

export type Origin = "synthetic" | "real";

/**
 * The question asked before a file is sent: is it synthetic demo data that the
 * person made, or a real document? There is no default, so the answer is a
 * choice and never a habit. A real document may be stored, marked as not
 * synthetic, and the page says that only synthetic demo data may be used here.
 */
export function OriginQuestion({
  value,
  onChange,
  disabled,
}: {
  value: Origin | null;
  onChange: (value: Origin) => void;
  disabled: boolean;
}) {
  const { t } = useTranslation("directions-intake");
  const legend = useId();
  const options: { value: Origin; label: string; Icon: typeof FlaskConical }[] =
    [
      { value: "synthetic", label: t("origin.synthetic"), Icon: FlaskConical },
      { value: "real", label: t("origin.real"), Icon: TriangleAlert },
    ];
  return (
    <div className="flex flex-col gap-2">
      <p id={legend} className="fs-14 font-medium text-foreground">
        {t("origin.question")}
      </p>
      <RadioGroup
        aria-labelledby={legend}
        value={value ?? ""}
        disabled={disabled}
        onValueChange={(next) => {
          const chosen = options.find((option) => option.value === next);
          if (chosen) onChange(chosen.value);
        }}
        className="flex flex-wrap gap-s2"
      >
        {options.map(({ value: optionValue, label, Icon }) => (
          <RadioGroupItem
            key={optionValue}
            value={optionValue}
            className="dx-choice"
          >
            <Icon className="size-4" aria-hidden="true" />
            {label}
          </RadioGroupItem>
        ))}
      </RadioGroup>
      {value === "real" ? (
        <p className="fs-14 flex items-start gap-2 text-warning" role="status">
          <TriangleAlert
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0"
          />
          {t("origin.realWarning")}
        </p>
      ) : null}
    </div>
  );
}

import { useId } from "react";

interface Option<T extends string> {
  value: T;
  label: string;
}

/**
 * A choice of a few, shown as radios because fewer than five options are all
 * in view at once. With `anyLabel` the first of them is "Any", which means no
 * filter.
 */
export function RadioChoice<T extends string>({
  legend,
  legendHidden = false,
  anyLabel,
  value,
  options,
  onChange,
}: {
  legend: string;
  /** What stands above the radios says it already, so it is only heard. */
  legendHidden?: boolean;
  anyLabel?: string;
  value: T | null;
  options: readonly Option<T>[];
  onChange: (value: T | null) => void;
}) {
  const name = useId();
  const all: readonly { value: T | null; label: string }[] = anyLabel
    ? [{ value: null, label: anyLabel }, ...options]
    : options;
  return (
    <fieldset className="space-y-1">
      <legend className={legendHidden ? "sr-only" : "fs-14 font-medium"}>
        {legend}
      </legend>
      <div className="grid grid-cols-2 gap-x-4">
        {all.map((option) => (
          <label
            key={option.value ?? "any"}
            className="fs-14 flex min-h-9 cursor-pointer items-center gap-2 pointer-coarse:min-h-11"
          >
            <input
              type="radio"
              name={name}
              className="size-4 accent-(--ring)"
              checked={value === option.value}
              onChange={() => {
                onChange(option.value);
              }}
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

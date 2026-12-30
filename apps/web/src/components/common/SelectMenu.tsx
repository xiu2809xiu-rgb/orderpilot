import type { ComponentProps } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import "./select-menu.css";

export interface MenuOption<Value extends string = string> {
  /** May be empty: an entry such as "All brands", which takes a choice back. */
  value: Value;
  label: string;
  /** The language of the label, when it is not the page's. */
  lang?: string;
}

interface SelectMenuProps<Value extends string> extends Pick<
  ComponentProps<typeof SelectTrigger>,
  | "id"
  | "aria-label"
  | "aria-describedby"
  | "className"
  | "disabled"
  | "onBlur"
  | "onFocus"
  | "size"
> {
  value: Value | "";
  options: readonly MenuOption<Value>[];
  onChange: (value: Value) => void;
  /** What the closed field says while its value is none of the options. */
  placeholder?: string;
  /** As wide as the choice it shows, not as its longest one: for a place where nothing else moves with it. */
  fitsChoice?: boolean;
}

/**
 * Radix reads an empty value as "nothing is chosen": it would show the
 * placeholder and draw the field muted. In our lists the entry for "all" has an
 * empty value and is a choice like any other, so it goes in under a name that
 * no option has.
 */
const EMPTY = "__empty__";
const inside = (value: string) => (value === "" ? EMPTY : value);

/**
 * A choice of one from a few, and the app's only dropdown for that: the
 * browser's own is drawn by the operating system, in no theme of ours, and a
 * lint rule keeps it out. The keys are the same (Enter, Space or an arrow
 * opens it, a letter finds a row, Escape leaves the choice as it was), and so
 * is what a screen reader says: a combobox with its options. The caller names
 * it, with a label for its `id` or an `aria-label`.
 */
export function SelectMenu<Value extends string>({
  value,
  options,
  onChange,
  placeholder,
  fitsChoice = false,
  className,
  disabled,
  ...trigger
}: SelectMenuProps<Value>) {
  const chosen = options.find((option) => option.value === value);
  const labels = options.map((option) => option.label);
  return (
    <Select
      value={chosen ? inside(chosen.value) : ""}
      disabled={disabled}
      onValueChange={(next) => {
        const option = options.find((one) => inside(one.value) === next);
        if (option) onChange(option.value);
      }}
    >
      <SelectTrigger
        className={cn(
          "gap-1.5 pointer-coarse:data-[size=default]:h-11 pointer-coarse:data-[size=sm]:h-11",
          className,
        )}
        {...trigger}
      >
        <span
          className="select-menu-value"
          data-labels={
            fitsChoice ? undefined : [placeholder ?? "", ...labels].join("\n")
          }
        >
          <SelectValue placeholder={placeholder}>
            {chosen ? (
              <span lang={chosen.lang}>{chosen.label}</span>
            ) : undefined}
          </SelectValue>
        </span>
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem
            key={option.value}
            value={inside(option.value)}
            lang={option.lang}
          >
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

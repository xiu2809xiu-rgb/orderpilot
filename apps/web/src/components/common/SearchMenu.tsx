import { Check, ChevronDown } from "lucide-react";
import { useState } from "react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { CONTROL_SKIN } from "@/components/ui/controlSkin";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export interface SearchOption {
  value: string;
  label: string;
  /** Said at the end of the row, such as a customer's number. */
  code?: string;
}

interface SearchMenuProps {
  /** For the label that names the field. */
  id: string;
  /** The label's own words: to a screen reader the open list is a dialog, and a dialog needs a name. */
  label: string;
  /** Empty while nothing is chosen. */
  value: string;
  /** The first row, which takes a choice back. */
  allLabel: string;
  options: readonly SearchOption[];
  onChange: (value: string) => void;
  searchLabel: string;
  emptyLabel: string;
  className?: string;
}

/**
 * SelectMenu for a list too long to scan, such as customers, vendors or items:
 * the closed field looks the same, and the open list starts with a search box.
 * What is chosen is the value, a Business Central number and never a name. A
 * value that none of the options has still narrows the list, so it is said.
 */
export function SearchMenu({
  id,
  label,
  value,
  allLabel,
  options,
  onChange,
  searchLabel,
  emptyLabel,
  className,
}: SearchMenuProps) {
  const [open, setOpen] = useState(false);
  const chosen = options.find((option) => option.value === value);
  const rows: readonly SearchOption[] = [
    { value: "", label: allLabel },
    ...options,
  ];
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        id={id}
        role="combobox"
        className={cn(
          "flex h-9 w-full items-center justify-between gap-1.5 rounded-md px-3 py-1 text-left text-sm pointer-coarse:h-11",
          CONTROL_SKIN,
          className,
        )}
      >
        <span className="truncate">{chosen?.label ?? (value || allLabel)}</span>
        <ChevronDown
          aria-hidden="true"
          className="-me-0.5 size-4 shrink-0 text-muted-foreground opacity-50"
        />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label={label}
        className="w-80 min-w-(--radix-popover-trigger-width) p-0"
      >
        <Command>
          <CommandInput placeholder={searchLabel} />
          {/* It ends in the middle of a row, eight and a half with a mouse
              and seven and a half with a finger, so a longer list shows that
              it goes on. In a low window it ends where the window does. */}
          <CommandList className="max-h-[min(19.5rem,calc(var(--radix-popover-content-available-height)-3rem))] pointer-coarse:max-h-[min(21rem,calc(var(--radix-popover-content-available-height)-3rem))]">
            <CommandEmpty>{emptyLabel}</CommandEmpty>
            <CommandGroup>
              {rows.map((option) => (
                <CommandItem
                  key={option.value}
                  value={`${option.label} ${option.value}`}
                  onSelect={() => {
                    onChange(option.value);
                    setOpen(false);
                  }}
                >
                  <span
                    className={cn(
                      "min-w-0 truncate",
                      option.value === value && "font-medium",
                    )}
                  >
                    {option.label}
                  </span>
                  {option.code === undefined ? null : (
                    <span className="numeral ml-auto shrink-0 text-muted-foreground">
                      {option.code}
                    </span>
                  )}
                  <Check
                    aria-hidden="true"
                    className={cn(
                      "size-4 text-primary",
                      option.code === undefined && "ml-auto",
                      option.value !== value && "invisible",
                    )}
                  />
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

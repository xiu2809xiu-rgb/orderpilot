import { Check, ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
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
import { FilterField } from "./FilterField";
import type { OrderRow } from "../orderRow";

export interface CustomerOption {
  no: string;
  name: string;
}

/** The customers that appear in the orders, by Business Central number: the name is shown, never matched. */
export function customersOf(rows: readonly OrderRow[]): CustomerOption[] {
  const seen = new Map<string, string>();
  for (const row of rows) {
    if (!seen.has(row.customerNo)) {
      seen.set(row.customerNo, row.customerName ?? row.customerNo);
    }
  }
  return [...seen]
    .map(([no, name]) => ({ no, name }))
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
}

/**
 * Many customers, so a search-as-you-type list rather than a select. The
 * number is what is chosen and what goes in the address. The button that opens
 * it looks as the selects beside it do, which it is to a person.
 */
export function CustomerFilter({
  options,
  value,
  onChange,
}: {
  options: readonly CustomerOption[];
  value: string | null;
  onChange: (customer: string | null) => void;
}) {
  const { t } = useTranslation("directions-orders");
  const id = useId();
  const [open, setOpen] = useState(false);
  const all = t("filters.allCustomers");
  const chosen = options.find((option) => option.no === value);
  return (
    <FilterField label={t("filters.customer")} htmlFor={id}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          id={id}
          role="combobox"
          className={cn(
            "od-control flex w-full items-center justify-between gap-2 rounded-md px-3 py-1 text-left text-sm",
            CONTROL_SKIN,
          )}
        >
          {/* A number that no order here has still narrows the list, so it is said. */}
          <span className="truncate">{chosen?.name ?? value ?? all}</span>
          <ChevronDown
            aria-hidden="true"
            className="-me-0.5 size-4 shrink-0 text-muted-foreground opacity-50"
          />
        </PopoverTrigger>
        {/* To a screen reader the list is a dialog, and a dialog needs a name. */}
        <PopoverContent
          align="start"
          aria-label={t("filters.customer")}
          className="w-(--radix-popover-trigger-width) p-0"
        >
          <Command>
            <CommandInput placeholder={t("filters.customerSearch")} />
            <CommandList>
              <CommandEmpty>{t("filters.customerNone")}</CommandEmpty>
              <CommandGroup>
                {[{ no: null, name: all }, ...options].map(({ no, name }) => (
                  <CommandItem
                    key={no ?? "all"}
                    value={no ? `${no} ${name}` : name}
                    className="pointer-coarse:min-h-11"
                    onSelect={() => {
                      onChange(no);
                      setOpen(false);
                    }}
                  >
                    <Check
                      aria-hidden="true"
                      className={cn(
                        "size-4",
                        no === value ? "opacity-100" : "opacity-0",
                      )}
                    />
                    <span className="truncate">{name}</span>
                    {no ? (
                      <span className="numeral ml-auto text-muted-foreground">
                        {no}
                      </span>
                    ) : null}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </FilterField>
  );
}

import type { SprRow } from "@orderpilot/shared";

/** What an SPR asks for: the item by its name, with its number. By its number alone when master data has no such item. */
export function SprItem({ item }: { item: SprRow["item"] }) {
  if (item.description === null) return item.no;
  return (
    <span className="flex max-w-64 min-w-40 flex-col gap-0.5 break-words whitespace-normal max-md:min-w-0 max-md:flex-row max-md:flex-wrap max-md:gap-x-2">
      {item.description}
      <span className="text-xs text-muted-foreground tabular-nums">
        {item.no}
      </span>
    </span>
  );
}

import type { DocumentListRow } from "@orderpilot/shared";

/** Whose paper it is. The customer's number stands under the name once a person has confirmed it. */
export function DocumentCompany({ row }: { row: DocumentListRow }) {
  if (row.company === null) return null;
  return (
    <span className="flex max-w-52 min-w-32 flex-col gap-0.5 break-words whitespace-normal max-md:min-w-0">
      {row.company}
      {row.customerNo === null ? null : (
        <span className="text-xs text-muted-foreground tabular-nums max-md:hidden">
          {row.customerNo}
        </span>
      )}
    </span>
  );
}

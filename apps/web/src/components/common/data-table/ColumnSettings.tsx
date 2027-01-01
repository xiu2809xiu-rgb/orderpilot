import { Columns3 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ColumnChoices, type ColumnChoicesProps } from "./ColumnChoices";

/** The Columns button of a list's toolbar, with the columns to show and their order behind it. */
export function ColumnSettings<Row>(props: ColumnChoicesProps<Row>) {
  const { t } = useTranslation("components");
  if (props.columns.every((column) => column.hideable === false)) return null;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline">
          <Columns3 aria-hidden="true" />
          {t("table.columns")}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={16}
        className="w-[min(20rem,calc(100vw-2rem))] space-y-s2"
      >
        {/* The twelve of Items fit for a mouse. For a finger the list ends in the middle of a row, which says that it goes on. */}
        <ColumnChoices
          {...props}
          listClassName="max-h-[min(26.75rem,calc(100dvh-14rem))] overflow-y-auto pointer-coarse:max-h-[min(22.5rem,calc(100dvh-14rem))]"
        />
      </PopoverContent>
    </Popover>
  );
}

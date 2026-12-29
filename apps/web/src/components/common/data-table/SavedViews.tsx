import { Bookmark } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { SavedViewList, type SavedViewListProps } from "./SavedViewList";

/** The Saved views button of a list's toolbar, with the views and the field that names a new one behind it. */
export function SavedViews(props: SavedViewListProps) {
  const { t } = useTranslation("components");
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline">
          <Bookmark aria-hidden="true" />
          {t("table.saved")}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72">
        <SavedViewList {...props} />
      </PopoverContent>
    </Popover>
  );
}

import { Crosshair } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

/** Shows on the page the words the type was read from. */
export function ShowOnPageButton({
  page,
  segmentId,
  onShow,
}: {
  page: number;
  segmentId: string | null;
  onShow: (page: number, segmentId: string | null) => void;
}) {
  const { t } = useTranslation("directions-intake");
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() => {
        onShow(page, segmentId);
      }}
      className="pointer-coarse:h-11"
    >
      <Crosshair aria-hidden="true" />
      {t("type.card.showOnPage")}
    </Button>
  );
}

import { Crosshair } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

/** Shows on the page the words that something was read from. */
export function ShowOnPageButton({
  page,
  segmentId,
  onShow,
  what,
}: {
  page: number;
  segmentId: string | null;
  onShow: (page: number, segmentId: string | null) => void;
  /** What is shown, for a card with more than one of these buttons: they are heard apart by it. */
  what?: string;
}) {
  const { t } = useTranslation("directions-intake");
  const label = t("type.card.showOnPage");
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-label={what ? `${label}: ${what}` : undefined}
      onClick={() => {
        onShow(page, segmentId);
      }}
      className="pointer-coarse:h-11"
    >
      <Crosshair aria-hidden="true" />
      {label}
    </Button>
  );
}

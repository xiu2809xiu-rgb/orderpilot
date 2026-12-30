import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

/**
 * The way on to the scripted review of one of the two sample files. It stands
 * under everything that was read, so it comes when all of that has its place.
 */
export function OpenDemoReview({
  note,
  onDemo,
}: {
  note?: string;
  onDemo: () => void;
}) {
  const { t } = useTranslation("directions-intake");
  return (
    <div className="dx-late flex flex-col items-start gap-2">
      {note ? <p className="fs-14 text-muted-foreground">{note}</p> : null}
      <Button type="button" onClick={onDemo} className="pointer-coarse:h-11">
        {t("readText.demoOpen")}
      </Button>
    </div>
  );
}

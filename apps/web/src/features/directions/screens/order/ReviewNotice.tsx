import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { UPLOAD_PATH, useUploadEntry } from "@/app/shell/demoParts";
import { Button } from "@/components/ui/button";

/**
 * What stands in place of a button for the task that confirms the fields read
 * from a PO. Only sample orders have that task, and their documents were never
 * uploaded, so there is nothing to open and the page says why. An uploaded PO
 * is confirmed on the Upload page before it becomes an order. A demo session is
 * also shown the labelled review of a sample, as a secondary link, so the way
 * the fields are confirmed can still be seen.
 */
export function ReviewNotice() {
  const { t } = useTranslation("directions-orders");
  const demo = useUploadEntry();
  return (
    <div className="od-review-notice fs-14">
      <p className="text-muted-foreground">{t("action.reviewNotice")}</p>
      {demo ? (
        <Button
          asChild
          variant="outline"
          size="sm"
          className="pointer-coarse:h-11"
        >
          <Link to={UPLOAD_PATH}>{t("action.reviewSample")}</Link>
        </Button>
      ) : null}
    </div>
  );
}

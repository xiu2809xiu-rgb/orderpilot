import { FilePlus2, Upload } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { UPLOAD_PATH } from "@/app/shell/demoParts";
import { Button } from "@/components/ui/button";
import type { useHomeActions } from "./useHomeActions";

/**
 * The two ways to start an order: Upload a PO, large and filled, and New order
 * beside it, smaller, for one that is typed in by hand (`useHomeActions` says
 * which are drawn). A role that may do neither has no such row.
 */
export function HomeActions({
  create,
  upload,
  newOrderLeads,
}: ReturnType<typeof useHomeActions>) {
  const { t } = useTranslation("directions-home");
  if (!create && !upload) return null;
  return (
    <div className="dx-late flex flex-wrap items-center gap-3">
      {upload ? (
        <Button asChild size="lg" className="h-12 px-6 text-base">
          <Link to={UPLOAD_PATH}>
            <Upload aria-hidden="true" />
            {t("actions.upload")}
          </Link>
        </Button>
      ) : null}
      {create ? (
        <Button asChild variant={newOrderLeads ? "default" : "outline"}>
          <Link to="/orders/new">
            <FilePlus2 aria-hidden="true" />
            {t("actions.newOrder")}
          </Link>
        </Button>
      ) : null}
    </div>
  );
}

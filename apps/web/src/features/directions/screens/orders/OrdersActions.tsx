import { Upload } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { UPLOAD_PATH, useUploadEntry } from "@/app/shell/demoParts";
import { Button } from "@/components/ui/button";

/**
 * Upload a PO, beside the head's one primary button (New order, which
 * OrdersScreen hands to the head). It shows only to a role that may upload,
 * and opens the upload and review page.
 */
export function OrdersActions() {
  const { t } = useTranslation("directions-orders");
  const mayUpload = useUploadEntry();
  if (!mayUpload) return null;
  return (
    <Button asChild variant="outline">
      <Link to={UPLOAD_PATH}>
        <Upload aria-hidden="true" />
        {t("actions.upload")}
      </Link>
    </Button>
  );
}

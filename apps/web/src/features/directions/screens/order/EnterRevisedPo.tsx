import { FilePen } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";

/** The way to the page that enters the revised PO that a customer sent. */
export function EnterRevisedPo({ to }: { to: string }) {
  const { t } = useTranslation("directions-orders");
  return (
    <Button asChild variant="outline" className="pointer-coarse:h-11">
      <Link to={to}>
        <FilePen aria-hidden="true" />
        {t("action.enterRevisedPo")}
      </Link>
    </Button>
  );
}

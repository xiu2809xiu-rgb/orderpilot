import { Mail } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { TaskTip } from "../home/TaskTip";

/**
 * The way to the request for a revised PO, in the same words as on Home. It
 * opens the order's messages, where the first version is written and read;
 * sending it finishes the person's task.
 */
export function AskRevisedPo({ to }: { to: string }) {
  const { t } = useTranslation("directions-home");
  const hintId = useId();
  const hint = t("needs.records.REQUEST_PO_REVISION");
  return (
    <>
      <TaskTip hint={hint}>
        <Button asChild className="pointer-coarse:h-11">
          <Link to={to} aria-describedby={hintId}>
            <Mail aria-hidden="true" />
            {t("needs.actions.REQUEST_PO_REVISION")}
          </Link>
        </Button>
      </TaskTip>
      <span id={hintId} className="sr-only">
        {hint}
      </span>
    </>
  );
}

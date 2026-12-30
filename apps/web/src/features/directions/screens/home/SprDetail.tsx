import type { WorkflowTask } from "@orderpilot/shared";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { formatQuantity } from "@/lib/format";
import { sprHref } from "./homeLinks";

/**
 * What an SPR task adds to its sentence: the SPR's own number, as the link to
 * it, and what is short ("707 short: Samsung SSD 1 TB NVMe"). Only what the
 * task carries: the page asks for nothing more. Nothing at all when the task
 * carries neither.
 */
export function SprDetail({
  task,
  showRef,
}: {
  task: WorkflowTask;
  /** False when the sentence already names the SPR and the button opens it. */
  showRef: boolean;
}) {
  const { t } = useTranslation("directions-home");
  const { ref, spr } = task;
  if ((!ref || !showRef) && !spr) return null;
  return (
    <>
      {ref && showRef ? (
        <Link to={sprHref(ref.recordNo)} className="home-fact-link">
          {ref.recordNo}
        </Link>
      ) : null}
      {spr ? (
        <span className="min-w-0">
          {t("needs.sprShort", {
            quantity: formatQuantity(spr.quantity),
            item: spr.itemDescription,
          })}
        </span>
      ) : null}
    </>
  );
}

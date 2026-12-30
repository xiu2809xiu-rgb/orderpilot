import { ArrowRight, ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { orderHref } from "../../home/homeLinks";

/**
 * The foot of the side panel: the way to the order's own page, and the way to
 * the order before or after it in the list. At either end of the list the
 * button stays where it is and does nothing, so the keyboard's place is not
 * lost. After a step the new order is said aloud, because the panel changed
 * under a button that kept its place.
 */
export function PeekFoot({
  orderNo,
  sentence,
  position,
  total,
  onStep,
}: {
  orderNo: string;
  /** The panel's one sentence about the order, to say aloud after a step. */
  sentence: string;
  /** Where the order stands in the list, from 1; null once the list has moved on without it. */
  position: number | null;
  total: number;
  onStep: (delta: -1 | 1) => void;
}) {
  const { t } = useTranslation("directions-orders");
  const [stepped, setStepped] = useState(false);
  const step = (delta: -1 | 1, ends: boolean) => ({
    variant: "outline" as const,
    size: "icon" as const,
    "aria-label": t(delta < 0 ? "peek.previous" : "peek.next"),
    "aria-disabled": ends || undefined,
    onClick: () => {
      if (ends) return;
      setStepped(true);
      onStep(delta);
    },
  });
  return (
    <>
      <Button asChild>
        <Link to={orderHref(orderNo)}>
          {t("peek.open")}
          <ArrowRight aria-hidden="true" />
        </Link>
      </Button>
      <span className="fs-14 ml-auto text-right text-muted-foreground tabular-nums">
        {position === null
          ? t("peek.notInList")
          : t("peek.position", { position, total })}
      </span>
      <Button {...step(-1, position === null || position <= 1)}>
        <ChevronUp aria-hidden="true" />
      </Button>
      <Button {...step(1, position === null || position >= total)}>
        <ChevronDown aria-hidden="true" />
      </Button>
      <span role="status" className="sr-only">
        {stepped ? t("peek.nowShown", { order: orderNo, lead: sentence }) : ""}
      </span>
    </>
  );
}

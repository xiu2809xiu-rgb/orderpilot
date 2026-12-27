import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SideSheet } from "@/components/common/SideSheet";
import { SheetTitle } from "@/components/ui/sheet";
import type { OrderRow } from "../orderRow";
import { focusPeekOpener } from "./peekFocus";
import { PeekFoot } from "./PeekFoot";
import { peekLead } from "./peekLead";
import { PeekOrder } from "./PeekOrder";
import "./peek.css";

interface Shown {
  row: OrderRow;
  position: number | null;
  total: number;
}

/**
 * The side panel: one order beside the list, so a person sees what is wrong
 * with it without leaving. It says the problem first, large, then where the
 * order is in its nine steps, then three facts. Its own page has everything
 * else, and the foot leads there and to the orders before and after it.
 */
export function OrderPeek({
  row,
  position,
  total,
  onStep,
  onClose,
  roleLabel,
}: {
  /** The order to show, or null when the panel is closed. */
  row: OrderRow | null;
  /** Where it stands in the list, from 1; null when the filters no longer show it. */
  position: number | null;
  total: number;
  onStep: (delta: -1 | 1) => void;
  onClose: () => void;
  roleLabel: (role: NonNullable<OrderRow["ownerRole"]>) => string;
}) {
  const { t } = useTranslation("directions-orders");
  // The panel slides out with the order it held: by then `row` is null.
  const [shown, setShown] = useState<Shown | null>(null);
  if (
    row &&
    (shown?.row !== row || shown.position !== position || shown.total !== total)
  ) {
    setShown({ row, position, total });
  }
  if (!shown) return null;
  const { orderNo, customerName, customerNo } = shown.row;
  const lead = peekLead(shown.row, t, roleLabel);
  return (
    <SideSheet
      open={row !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onCloseAutoFocus={(event) => {
        // Back to what opened it, not to the top of the page.
        if (focusPeekOpener(orderNo)) event.preventDefault();
      }}
      described
      region={t("peek.region")}
      regionKey={orderNo}
      head={
        <>
          <SheetTitle className="numeral fs-14">{orderNo}</SheetTitle>
          <span className="fs-14 text-muted-foreground">
            {customerName ?? customerNo}
          </span>
        </>
      }
      foot={
        <PeekFoot
          orderNo={orderNo}
          sentence={lead.sentence}
          position={shown.position}
          total={shown.total}
          onStep={onStep}
        />
      }
    >
      <PeekOrder row={shown.row} lead={lead} />
    </SideSheet>
  );
}

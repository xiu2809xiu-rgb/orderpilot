import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { AttachmentItem } from "@/components/document-form";
import { useUploadEntry } from "@/app/shell/demoParts";
import { useOrdersSource } from "@/lib/api/generated/endpoints/orders/orders";
import { formatDayTime } from "@/lib/format";
import { OrderSourceRow } from "./OrderSourceRow";
import { documentPath } from "./seededOrderValues";
import type { SeededOrder } from "./useSeededOrder";

export interface OrderSourceView {
  /** The footer's list: empty for an order that was not made from a document. */
  attachments: readonly AttachmentItem[];
  /** The Documents tab's content, or null when the order has no source. */
  documentsTab: ReactNode;
}

const NONE: OrderSourceView = { attachments: [], documentsTab: null };

/**
 * Where the order on this form came from, for its footer and its Documents tab.
 * A form started from a PO knows it already. A saved order asks the server,
 * which says more to the uploader than to anyone else, and the person's name
 * never comes with it.
 */
export function useOrderSourceView(
  orderNo: string | null,
  seeded: SeededOrder | null,
): OrderSourceView {
  const { t } = useTranslation("orders");
  // The document page is a demo part: where it is not open, the name is plain text.
  const canOpen = useUploadEntry();
  // An order made from a document rests on CONFIRMED: Reopen is closed while it holds an order.
  const state = t("attachments.states.confirmed");
  const read = useOrdersSource(orderNo ?? "", {
    query: { enabled: orderNo !== null && seeded === null, retry: false },
  });
  if (seeded) {
    const { document } = seeded.seed;
    return view(
      t("source.madeFrom", { file: document.fileName }),
      canOpen ? documentPath(document.id) : null,
      t("source.confirmed", { time: formatDayTime(document.confirmedAt) }),
      state,
    );
  }
  const source = read.data?.data;
  if (!source) return NONE;
  const when = formatDayTime(source.confirmedAt);
  const detail = t(
    source.confirmedByYou ? "source.confirmedYou" : "source.confirmed",
    { time: when },
  );
  if (source.mine && source.documentId !== null && source.fileName !== null) {
    return view(
      t("source.madeFrom", { file: source.fileName }),
      canOpen ? documentPath(source.documentId) : null,
      detail,
      state,
    );
  }
  return view(t("source.madeFromPo"), null, detail, state);
}

function view(
  name: string,
  href: string | null,
  detail: string,
  state: string,
): OrderSourceView {
  return {
    attachments: [
      { id: "source", name, note: state, ...(href ? { to: href } : {}) },
    ],
    documentsTab: <OrderSourceRow name={name} href={href} detail={detail} />,
  };
}

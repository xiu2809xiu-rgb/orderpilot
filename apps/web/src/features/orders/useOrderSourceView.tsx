import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { AttachmentItem } from "@/components/document-form";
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
  const read = useOrdersSource(orderNo ?? "", {
    query: { enabled: orderNo !== null && seeded === null, retry: false },
  });
  if (seeded) {
    const { document } = seeded.seed;
    return view(
      t("source.madeFrom", { file: document.fileName }),
      documentPath(document.id),
      t("source.confirmed", { time: formatDayTime(document.confirmedAt) }),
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
      documentPath(source.documentId),
      detail,
    );
  }
  return view(t("source.madeFromPo"), null, detail);
}

function view(
  name: string,
  href: string | null,
  detail: string,
): OrderSourceView {
  return {
    attachments: [{ id: "source", name, ...(href ? { href } : {}) }],
    documentsTab: <OrderSourceRow name={name} href={href} detail={detail} />,
  };
}

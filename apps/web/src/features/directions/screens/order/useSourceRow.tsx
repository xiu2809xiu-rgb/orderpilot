import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useUploadEntry } from "@/app/shell/demoParts";
import { OrderSourceRow } from "@/features/orders/OrderSourceRow";
import { documentPath } from "@/features/orders/seededOrderValues";
import { useOrdersSource } from "@/lib/api/generated/endpoints/orders/orders";
import { formatDayTime } from "@/lib/format";

/**
 * The customer PO an order was made from, as a row for the Documents tab, or
 * null when it was not made from one (typed in here, or a sample). The owner of
 * the upload gets its name and a link back; anyone else reads that it was made
 * from a customer PO, and no name of a person or file comes with it.
 */
export function useSourceRow(orderNo: string): ReactNode {
  const { t } = useTranslation("directions-orders");
  const canOpen = useUploadEntry();
  const source = useOrdersSource(orderNo, { query: { retry: false } }).data
    ?.data;
  if (!source) return null;
  const detail = t(
    source.confirmedByYou
      ? "documents.source.confirmedYou"
      : "documents.source.confirmed",
    { time: formatDayTime(source.confirmedAt) },
  );
  const linked =
    source.mine && source.documentId !== null && source.fileName !== null;
  return (
    <OrderSourceRow
      name={
        linked
          ? t("documents.source.madeFrom", { file: source.fileName })
          : t("documents.source.madeFromPo")
      }
      href={linked && canOpen ? documentPath(source.documentId ?? "") : null}
      detail={detail}
    />
  );
}

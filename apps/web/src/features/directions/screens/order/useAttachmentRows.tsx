import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useUploadEntry } from "@/app/shell/demoParts";
import { attachmentFacts } from "@/features/orders/attachmentModel";
import { OrderSourceRow } from "@/features/orders/OrderSourceRow";
import { useOrdersAttachmentsOf } from "@/lib/api/generated/endpoints/orders/orders";
import { formatDayTime } from "@/lib/format";

/**
 * The files attached to an order (#656), as rows for the Documents tab, or
 * null when there are none. Only the uploader reads a file's name and gets a
 * link back; everyone else reads that a file is attached and where it stands,
 * and no name of a file or of a person.
 */
export function useAttachmentRows(orderNo: string): ReactNode {
  const { t } = useTranslation("directions-orders");
  const canOpen = useUploadEntry();
  const list = useOrdersAttachmentsOf(orderNo, { query: { retry: false } }).data
    ?.data;
  if (!list || list.length === 0) return null;
  return (
    <>
      {attachmentFacts(list, canOpen).map((fact) => (
        <OrderSourceRow
          key={fact.id}
          name={
            fact.fileName === null
              ? t("documents.attachments.someoneElses")
              : t("documents.attachments.file", { file: fact.fileName })
          }
          href={fact.href}
          detail={t("documents.attachments.detail", {
            state: t(`documents.attachments.states.${fact.state}`),
            time: formatDayTime(fact.attachedAt),
          })}
        />
      ))}
    </>
  );
}

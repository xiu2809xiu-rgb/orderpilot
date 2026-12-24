import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { AttachmentItem } from "@/components/document-form";
import { useUploadEntry } from "@/app/shell/demoParts";
import { useOrdersAttachmentsOf } from "@/lib/api/generated/endpoints/orders/orders";
import { formatDayTime } from "@/lib/format";
import { attachmentFacts } from "./attachmentModel";
import { OrderSourceRow } from "./OrderSourceRow";

export interface OrderAttachmentView {
  /** For the footer: one item for each attached file. */
  items: readonly AttachmentItem[];
  /** For the Documents tab: one row for each, or null when there is none. */
  rows: ReactNode;
  /** False while the list is on its way or could not be read. */
  ready: boolean;
  /** Why the list could not be read, or null: the footer says so, with a retry. */
  error: unknown;
  retry: () => void;
}

const NONE: OrderAttachmentView = {
  items: [],
  rows: null,
  ready: false,
  error: null,
  retry: () => undefined,
};

/**
 * The files attached to a saved order, for its footer and its Documents tab
 * (#656). The uploader reads the name and gets a link; anyone else reads that
 * a file is attached and where it stands, and no name of a file or a person.
 */
export function useOrderAttachments(
  orderNo: string | null,
): OrderAttachmentView {
  const { t } = useTranslation("orders");
  const canOpen = useUploadEntry();
  const read = useOrdersAttachmentsOf(orderNo ?? "", {
    query: { enabled: orderNo !== null, retry: false },
  });
  const list = read.data?.data;
  if (!list)
    return {
      ...NONE,
      error: read.isError ? read.error : null,
      retry: () => {
        void read.refetch();
      },
    };
  const facts = attachmentFacts(list, canOpen);
  if (facts.length === 0) return { ...NONE, ready: true };
  const nameOf = (fileName: string | null) =>
    fileName === null
      ? t("attachments.someoneElses")
      : t("attachments.file", { file: fileName });
  return {
    ...NONE,
    ready: true,
    items: facts.map((fact) => ({
      id: fact.id,
      name: nameOf(fact.fileName),
      note: t(`attachments.states.${fact.state}`),
      ...(fact.href ? { to: fact.href } : {}),
    })),
    rows: (
      <>
        {facts.map((fact) => (
          <OrderSourceRow
            key={fact.id}
            name={nameOf(fact.fileName)}
            href={fact.href}
            detail={t("attachments.detail", {
              state: t(`attachments.states.${fact.state}`),
              time: formatDayTime(fact.attachedAt),
            })}
          />
        ))}
      </>
    ),
  };
}

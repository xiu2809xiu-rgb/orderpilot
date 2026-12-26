import { useTranslation } from "react-i18next";
import { useOrdersOne } from "@/lib/api/generated/endpoints/orders/orders";
import { DraftCard } from "./DraftCard";
import { MessageList } from "./MessageList";
import { MessagesNotes } from "./MessagesNotes";
import { useMessages } from "./useMessages";

/**
 * The messages to the customer of one order. Loaded when the tab is first
 * opened, with every word it needs.
 */
export default function MessagesTab({ orderNo }: { orderNo: string }) {
  const { t } = useTranslation(["drafts", "components", "common"]);
  const order = useOrdersOne(orderNo, { query: { retryOnMount: false } });
  const messages = useMessages(orderNo);
  return (
    <div className="space-y-s3">
      <MessagesNotes detail={order.data?.data} />
      <MessageList messages={messages} emptyText={t("empty")}>
        {(draft) => <DraftCard key={draft.id} draft={draft} />}
      </MessageList>
    </div>
  );
}

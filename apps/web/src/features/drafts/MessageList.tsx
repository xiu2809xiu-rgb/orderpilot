import type { Draft } from "@orderpilot/shared";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  ErrorPanel,
  PartialNotice,
  PermissionDenied,
} from "@/components/common/states";
import { Skeleton } from "@/components/ui/skeleton";
import { isForbidden } from "@/lib/query-status";
import { MessagesPager } from "./MessagesPager";
import { MESSAGES_PAGE_SIZE, type useMessages } from "./useMessages";

/** The list in each of its states: loading, refused, failed, empty and filled. */
export function MessageList({
  messages,
  creating,
  writing,
  emptyText,
  onPage,
  children,
}: {
  messages: ReturnType<typeof useMessages>;
  /** The cards of messages on their way. */
  creating: ReactNode;
  /** One is being written, so the list does not say there is none. */
  writing: boolean;
  emptyText: string;
  onPage: (page: number) => void;
  children: (draft: Draft) => ReactNode;
}) {
  const { t } = useTranslation("directions-orders");
  const { list, page } = messages;
  if (list.isPending) {
    return (
      <div aria-busy="true" className="space-y-s2">
        <p role="status" className="sr-only">
          {t("order.messages.loading")}
        </p>
        <Skeleton className="h-32" />
      </div>
    );
  }
  const retry = () => {
    void list.refetch();
  };
  if (!list.data) {
    return isForbidden(list.error) ? (
      <PermissionDenied />
    ) : (
      <ErrorPanel error={list.error} onRetry={retry} />
    );
  }
  const { data, meta } = list.data;
  return (
    <div className="space-y-s2">
      {list.isError ? <PartialNotice onRetry={retry} /> : null}
      {creating}
      {meta.total === 0 && !writing ? (
        <p className="fs-14 max-w-[72ch] text-muted-foreground">{emptyText}</p>
      ) : null}
      {data.map(children)}
      <MessagesPager
        page={page}
        pageSize={MESSAGES_PAGE_SIZE}
        total={meta.total}
        onPage={onPage}
      />
    </div>
  );
}

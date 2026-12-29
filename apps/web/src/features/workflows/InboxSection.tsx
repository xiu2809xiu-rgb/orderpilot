import { Fragment, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { SectionCard } from "@/components/common";
import { QueryBoundary } from "./QueryBoundary";

interface InboxSectionProps<T> {
  title: string;
  description?: string;
  actions?: ReactNode;
  query: {
    isPending: boolean;
    isError: boolean;
    error: unknown;
    refetch: () => unknown;
    data?: { data: readonly T[]; meta: { total: number } } | undefined;
  };
  row: (item: T) => ReactNode;
  /** What to say when the list has no rows. */
  empty: ReactNode;
  /** What stands under the list, whether it has rows or not. */
  foot?: ReactNode;
}

/**
 * One list of the inbox pages: tasks or reminders, of stored records or of the
 * samples. A list longer than one answer says so under its last row, because
 * the page's own count is of the whole list.
 */
export function InboxSection<T extends { readonly id: string }>({
  title,
  description,
  actions,
  query,
  row,
  empty,
  foot,
}: InboxSectionProps<T>) {
  const { t } = useTranslation("workflows");
  const rows = query.data?.data ?? [];
  const total = query.data?.meta.total ?? 0;
  return (
    <SectionCard
      title={title}
      {...(description ? { description } : {})}
      actions={actions}
      work
    >
      <QueryBoundary query={query}>
        {rows.length === 0 ? (
          empty
        ) : (
          <>
            <ul className="divide-y divide-border">
              {rows.map((item) => (
                <Fragment key={item.id}>{row(item)}</Fragment>
              ))}
            </ul>
            {total > rows.length ? (
              <p className="fs-14 border-t border-border pt-3 text-muted-foreground">
                {t("inbox.first", { shown: rows.length, total })}
              </p>
            ) : null}
          </>
        )}
      </QueryBoundary>
      {foot}
    </SectionCard>
  );
}

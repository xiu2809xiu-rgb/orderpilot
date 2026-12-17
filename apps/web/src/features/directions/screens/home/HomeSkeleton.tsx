import { useTranslation } from "react-i18next";
import { cuesFor } from "@/features/nav";
import { Skeleton } from "@/components/ui/skeleton";
import { useSessionStore } from "@/stores/session";
import { useHomeAccess } from "./homeAccess";

/**
 * Home's own shape while its chunk loads, for the role that is signed in: the
 * head with the numbers beside it, then the same rows as the page. A role with
 * an inbox has the timeline beside the orders in each step where it reads the
 * tracker, then "Needs you" across the page and its added block if it has one
 * (the overdue orders). A role without one has the two columns
 * of its list beside its shortcuts, and its added block (the refused actions)
 * under them. A role that has no counts has no block beside the head, as on the
 * page itself. It is announced once as loading; its blocks are empty, so they
 * say nothing of their own.
 */
export function HomeSkeleton() {
  const { t } = useTranslation("components");
  const access = useHomeAccess();
  const session = useSessionStore((state) => state.session);
  const counts = cuesFor(session).length;
  return (
    <div role="status" aria-busy="true" className="dx-sheet dx-page">
      <span className="sr-only">{t("states.loading")}</span>
      <div className="dx-home-box">
        <div className="dx-home-head">
          <div className="flex flex-col gap-2">
            <Skeleton className="h-8 w-72 max-w-full" />
            <Skeleton className="h-4 w-96 max-w-full" />
          </div>
          {counts > 0 ? (
            <Skeleton className="h-96 @min-[66rem]:h-48" data-numbers="" />
          ) : null}
        </div>
      </div>
      {access.block === "tasks" ? (
        // As on the page: the timeline beside the orders in each step where
        // the role reads the tracker, then Needs you across the whole width,
        // then the added block if the role has one.
        <>
          <div
            className="dx-grid-gap grid items-start lg:grid-cols-2"
            data-pair=""
          >
            <Skeleton className="h-80" />
            {access.tracker ? (
              <Skeleton className="h-56" data-flows="" />
            ) : null}
          </div>
          <Skeleton className="h-80" data-block={access.block} />
          {access.extra ? (
            <Skeleton className="h-80" data-extra={access.extra} />
          ) : null}
        </>
      ) : (
        <>
          <div
            className="dx-grid-gap grid lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]"
            data-block={access.block}
          >
            <Skeleton className="h-80" />
            <Skeleton className="h-56" />
          </div>
          {access.extra ? (
            // The room of the added block, full width under the top row, so the
            // page does not move when it arrives.
            <Skeleton className="h-80" data-extra={access.extra} />
          ) : null}
        </>
      )}
    </div>
  );
}

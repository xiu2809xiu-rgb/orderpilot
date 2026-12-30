import { useTranslation } from "react-i18next";
import "@/components/parts/parts.css";
import { Skeleton } from "@/components/ui/skeleton";
import { hasPermission, useSessionStore } from "@/stores/session";
import "../orders/orders.css";
import "./order.css";

/** The steps of an order, and the lines most orders have. */
const STEPS = 9;
const LINES = 3;

/** A fact of the card beside the stage: its name, then what it is. */
function Fact() {
  return (
    <div className="od-fact">
      <Skeleton className="h-4 w-20" />
      <Skeleton className="mt-0.5 h-5 w-24" />
    </div>
  );
}

/** One row of the order's lines. A table is still while it loads, like every other. */
function Line() {
  return (
    <div className="flex h-10 items-center justify-between gap-s3 border-b border-border px-3 last:border-b-0">
      <Skeleton still className="h-5 w-48" />
      <Skeleton still className="h-5 w-16 max-md:hidden" />
      <Skeleton still className="h-5 w-20" />
    </div>
  );
}

/**
 * The order page while it loads, in the page's own frames: the number and the
 * customer, the stage beside the facts, the nine steps, and the lines under
 * their tabs. What comes takes the place of the block that stood for it. It is
 * announced once as loading, and its blocks are hidden.
 */
export function OrderSkeleton() {
  const { t } = useTranslation("components");
  // A role that holds tasks is told about its own beside the title. On a phone
  // that is a line more above the cards.
  const hasInbox = hasPermission(
    useSessionStore((state) => state.session),
    "tasks.complete",
  );
  return (
    <div role="status" aria-busy="true" className="dx-sheet dx-page od-order">
      <span className="sr-only">{t("states.loading")}</span>
      <div className="dx-page-head" aria-hidden="true">
        <div className="od-title-row">
          <Skeleton className="h-8 w-32" />
          {/* The badge opens what it means, so a finger has its 44 px. */}
          <div className="flex items-center pointer-coarse:min-h-11">
            <Skeleton className="h-6 w-18" />
          </div>
          <Skeleton className="h-5 w-52 max-w-full" />
        </div>
        {hasInbox ? (
          <div className="dx-page-actions">
            <Skeleton className="h-5 w-56 max-w-full" />
          </div>
        ) : null}
      </div>
      <div className="od-top-row" aria-hidden="true">
        <div className="od-status dx-card">
          <div className="od-status-head">
            <div className="od-fact">
              <Skeleton className="h-6 w-28" />
              <Skeleton className="mt-0.5 h-7 w-44" />
            </div>
            <div className="od-fact od-status-held">
              <Skeleton className="h-4 w-12" />
              <Skeleton className="mt-0.5 h-5 w-20" />
            </div>
          </div>
          {/* Most orders have a reason here, of two lines. */}
          <div className="od-status-sentence flex flex-col">
            <Skeleton className="my-0.5 h-4" />
            <Skeleton className="my-0.5 h-4 w-3/5" />
          </div>
          <div className="od-latest">
            {/* One line, or two on a phone. */}
            <div className="flex w-96 max-w-full flex-col">
              <Skeleton className="my-0.5 h-4" />
              <Skeleton className="my-0.5 h-4 w-1/3 sm:hidden" />
            </div>
            <Skeleton className="h-8 w-20 pointer-coarse:h-11" />
          </div>
        </div>
        <div className="od-facts-bar dx-card">
          <div className="od-fact">
            <Skeleton className="h-6 w-14" />
            <Skeleton className="mt-0.5 h-7 w-36" />
            <Skeleton className="h-4 w-24" />
          </div>
          <Fact />
          <Fact />
          <Fact />
        </div>
      </div>
      <div className="dx-grid dx-page" aria-hidden="true">
        <div className="dx-card od-journey-card">
          <div className="od-journey-head">
            <div className="od-journey-title">
              <Skeleton className="h-6 w-20" />
              <Skeleton className="h-4 w-44" />
            </div>
            <Skeleton className="h-6 w-48 max-w-full" />
          </div>
          <div className="od-rail-scroll overflow-hidden">
            <div className="jr min-h-25.5 max-md:min-h-30" data-size="full">
              {Array.from({ length: STEPS }, (_, index) => (
                <div key={index} className="jr-step">
                  <Skeleton className="size-6.5 rounded-full" />
                  <div className="jr-text">
                    <Skeleton className="h-4 w-20 max-w-full" />
                    <Skeleton className="h-4 w-12" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="dx-card dx-card-work od-details flex flex-col gap-s2">
          <Skeleton className="h-11.5 w-full max-w-xl rounded-full pointer-coarse:h-13.5" />
          <div className="od-lines-scroll overflow-hidden">
            {Array.from({ length: 1 + LINES }, (_, index) => (
              <Line key={index} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

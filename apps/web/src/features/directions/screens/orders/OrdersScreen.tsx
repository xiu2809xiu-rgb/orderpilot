import { FilePlus2, Inbox } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { PageHeader, PermissionDenied } from "@/components/common";
import { EmptyState } from "@/components/parts/EmptyState";
import { hasPermission, useSessionStore } from "@/stores/session";
import { NO_FILTERS } from "./ordersQuery";
import { OrdersActions } from "./OrdersActions";
import { OrdersWorkspace } from "./OrdersWorkspace";
import "./orders.css";
import { PastDueBadge } from "./PastDueBadge";
import { OrderPeek } from "./peek/OrderPeek";
import { useOrdersWorkspace } from "./useOrdersWorkspace";

/**
 * Orders: one workspace in place of the Orders page and the order tracker.
 * The views, the search and one Filters button run across the top, and one
 * table holds every order with its journey. A click on a row opens the order
 * in a panel beside the list; the number opens the order's own page. The
 * address carries every choice, so a link from the home screen opens the list
 * already filtered. A role that may not read orders sees the title and the
 * refusal, and nothing to filter.
 */
export default function OrdersScreen() {
  // The rows' timers, tags and masked amounts read "directions-parts", and the
  // printout reads "list-page". Loaded here, they arrive while the page first
  // loads; left to the rows, they would take a page already on screen away and
  // flash its skeleton after the rows (app/pageWords.test.ts).
  const { t } = useTranslation([
    "directions-orders",
    "directions-parts",
    "list-page",
  ]);
  const { t: tc } = useTranslation("common");
  const w = useOrdersWorkspace();
  const navigate = useNavigate();
  const [peekNo, setPeekNo] = useState<string | null>(null);
  const { filtered, status } = w;
  const peekIndex = filtered.findIndex((row) => row.orderNo === peekNo);
  // The list refreshes by itself, and what it brings can take the open order
  // out of what the filters show. The panel then stays, because a person is
  // reading it, and says that the order is no longer in the list.
  const peeked =
    filtered[peekIndex] ??
    w.data.rows.find((row) => row.orderNo === peekNo) ??
    null;
  const empty = status === "ready" && w.data.rows.length === 0;
  // The empty page names the way in that this role has, so it is never a dead end.
  const mayCreate = hasPermission(
    useSessionStore((state) => state.session),
    "orders.create",
  );

  return (
    <div className="od-page">
      <PageHeader
        title={t("title")}
        {...(status === "ready"
          ? { total: w.shown.stored, samples: w.shown.samples }
          : {})}
        waiting={status === "loading" ? "samples" : undefined}
        meta={
          status === "loading" ? (
            // As large as the past-due pill below.
            <span className="block h-6 w-36 pointer-coarse:h-11" />
          ) : status === "ready" ? (
            <PastDueBadge
              count={w.late.stored}
              samples={w.late.samples}
              pressed={w.query.overdue}
              onToggle={() => {
                // On: every other filter clears too, so the count this pill
                // just said is exactly what the list then shows. Off: only
                // its own flag goes, same as its switch in the Filters panel.
                w.change(
                  w.query.overdue
                    ? { overdue: false }
                    : { ...NO_FILTERS, search: "", view: "all", overdue: true },
                );
              }}
            />
          ) : null
        }
        actions={status === "forbidden" ? undefined : <OrdersActions />}
        {...(mayCreate && status !== "forbidden"
          ? {
              primaryAction: {
                label: t("actions.newOrder"),
                icon: FilePlus2,
                href: "/orders/new",
                onRun: () => {
                  void navigate("/orders/new");
                },
              },
            }
          : {})}
      />
      {status === "forbidden" ? (
        <PermissionDenied />
      ) : empty ? (
        <EmptyState
          icon={Inbox}
          title={t("empty.title")}
          description={t(
            mayCreate ? "empty.descriptionCreate" : "empty.description",
          )}
        />
      ) : (
        <OrdersWorkspace w={w} onPeek={setPeekNo} />
      )}
      <OrderPeek
        row={peeked}
        position={peekIndex < 0 ? null : peekIndex + 1}
        total={filtered.length}
        roleLabel={(role) => tc(`roles.${role}`)}
        onStep={(delta) => {
          const next = filtered[peekIndex + delta];
          if (next) setPeekNo(next.orderNo);
        }}
        onClose={() => {
          setPeekNo(null);
        }}
      />
    </div>
  );
}

import type { TrackerOrder } from "@orderpilot/shared";
import { ArrowRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Money } from "@/components/common/Money";
import { Button } from "@/components/ui/button";
import { Amount } from "../orders/Amount";
import { BlockPart } from "./BlockPart";
import { LeadBones, LineBones } from "./HomeBones";
import { HomeLead } from "./HomeLead";
import { HomeLine } from "./HomeLine";
import { useOrderLinks } from "./homeLinks";
import { BLOCK_ROWS, type useBlockQueries } from "./useBlockQueries";

/** The whole list this block is the top of. */
const ALL = "/orders?overdue=true";

/**
 * The orders that are late the longest: the list of a role without an inbox
 * that neither manages settings nor reads the audit trail, and the one a role
 * that decides approvals and reads the tracker has below its timeline. Each
 * says whose order it is, where it stands and how late it is. The server masks
 * the value for a role whose prices are hidden (#291), and the first order
 * then draws the Orders page's mask with its reason.
 */
export function OverdueBlock({
  query,
  lead,
}: {
  query: ReturnType<typeof useBlockQueries>["overdue"];
  lead: boolean;
}) {
  const { t } = useTranslation("directions-home");
  const { t: tHome } = useTranslation("home");
  const links = useOrderLinks();
  const orders: TrackerOrder[] = query.data?.data ?? [];
  const first = (order: TrackerOrder) => (
    <HomeLead
      sentence={t("block.overdue.lead", {
        orderNo: order.orderNo,
        count: order.overdue.daysOverdue,
      })}
      facts={
        <>
          <span>{order.status.label}</span>
          <span>{order.customerName}</span>
          {order.amount?.masked === false && order.amount.value !== null ? (
            <Money value={order.amount.value} currency={order.currencyCode} />
          ) : order.amount ? (
            <Amount
              field={order.amount}
              currency={order.currencyCode ?? "USD"}
            />
          ) : null}
        </>
      }
      action={
        <Button asChild size="lg" className="w-full sm:w-auto">
          <Link
            to={links.order(order.orderNo)}
            aria-label={t("block.actionOn", {
              action: tHome("overdue.open"),
              record: order.orderNo,
            })}
          >
            {tHome("overdue.open")}
            <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      }
    />
  );
  return (
    <BlockPart
      title={tHome("overdue.title")}
      query={query}
      items={orders}
      lead={lead ? first : undefined}
      line={(order) => (
        <HomeLine
          key={order.orderNo}
          to={links.order(order.orderNo)}
          title={order.customerName}
          when={t("block.overdue.late", { count: order.overdue.daysOverdue })}
          meta={`${order.orderNo} · ${order.status.label}`}
          orderNo={order.orderNo}
        />
      )}
      waiting={
        lead ? (
          <>
            <LeadBones manyFacts />
            <LineBones rows={BLOCK_ROWS - 1} className="mt-4" more />
          </>
        ) : (
          <LineBones rows={BLOCK_ROWS} more />
        )
      }
      empty={{
        title: tHome("overdue.emptyTitle"),
        description: tHome("overdue.emptyDescription"),
      }}
      viewAll={{
        to: ALL,
        total: query.data?.meta.total ?? 0,
        // The tracker follows only the sample orders for now.
        samples: query.data?.meta.mock ?? false,
      }}
    />
  );
}

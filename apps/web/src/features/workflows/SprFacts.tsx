import type { SprDetail } from "@orderpilot/shared";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useOrderLinks } from "@/features/directions/screens/home/homeLinks";
import { RecordLink, StatusBadge } from "@/components/common";
import { cn } from "@/lib/utils";
import { formatAmount, formatQuantity } from "./format";
import { SprMoney } from "./SprMoney";

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd data-numeric className="break-words font-medium">
        {children}
      </dd>
    </div>
  );
}

// A coarse pointer gets a 44 px target; inline-flex keeps the link in its line
// of text.
const LINK =
  "text-primary underline-offset-4 hover:underline pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center";

/** Money as the rest of the app writes it: the currency, then the amount. */
function money(amount: string, currency: string): string {
  return `${currency} ${formatAmount(amount)}`;
}

/** The request itself: vendor, item, quantity and amount, each record a link. */
export function SprSummary({ spr }: { spr: SprDetail }) {
  const { t } = useTranslation("workflows");
  const links = useOrderLinks();
  return (
    <dl className="grid gap-s2 sm:grid-cols-2">
      <Fact label={t("spr.vendor")}>
        <RecordLink
          to={`/master-data/vendors/${spr.vendor.no}`}
          className={LINK}
        >
          {spr.vendor.name}
        </RecordLink>{" "}
        ({spr.vendor.no})
      </Fact>
      <Fact label={t("spr.item")}>
        <RecordLink to={`/master-data/items/${spr.item.no}`} className={LINK}>
          {spr.item.description}
        </RecordLink>{" "}
        ({spr.item.no})
      </Fact>
      <Fact label={t("spr.quantity")}>{formatQuantity(spr.quantity)}</Fact>
      <Fact label={t("spr.unitCost")}>
        <SprMoney amount={spr.unitCost} currency={spr.currencyCode} />
      </Fact>
      <Fact label={t("spr.amount")}>
        <SprMoney amount={spr.amount} currency={spr.currencyCode} />
      </Fact>
      {spr.orderNo ? (
        <Fact label={t("spr.order")}>
          <RecordLink
            to={links.order(spr.orderNo)}
            className={cn(LINK, "font-mono")}
          >
            {spr.orderNo}
          </RecordLink>
        </Fact>
      ) : null}
    </dl>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-s1">
      <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {title}
      </h3>
      <dl className="grid gap-s2 sm:grid-cols-3">{children}</dl>
    </section>
  );
}

/** Business Central's three figures that say what of the stock is free. */
function AvailableStock({ basis }: { basis: SprDetail["basis"] }) {
  const { t } = useTranslation("workflows");
  return (
    <>
      <Fact label={t("spr.qtyOnSalesOrder")}>
        {formatQuantity(basis.qtyOnSalesOrder)}
      </Fact>
      <Fact label={t("spr.qtyOnPurchOrder")}>
        {formatQuantity(basis.qtyOnPurchOrder)}
      </Fact>
      <Fact label={t("spr.availableStock")}>
        {formatQuantity(basis.availableStock)}
      </Fact>
    </>
  );
}

/**
 * Why there is an SPR: first the stock and sales Spectra raises one from, then
 * the order whose shortfall sets the suggested quantity. With no order behind
 * the SPR the second part goes, and the stock keeps its own figures.
 */
export function SprBasis({ basis }: { basis: SprDetail["basis"] }) {
  const { t } = useTranslation("workflows");
  const { ordered, shortfall } = basis;
  const forAnOrder = ordered !== null && shortfall !== null;
  return (
    <div className="space-y-s3">
      <Group title={t("spr.stockAndSales")}>
        <Fact label={t("spr.inventory")}>
          {formatQuantity(basis.inventory)}
        </Fact>
        <Fact label={t("spr.runRate3m")}>
          {formatQuantity(basis.runRate3m)}
        </Fact>
        <Fact label={t("spr.monthsOfCover")}>
          {basis.monthsOfCover === null ? (
            t("spr.noSales")
          ) : (
            <span className="inline-flex max-w-full flex-wrap items-center gap-2">
              {formatAmount(basis.monthsOfCover)}
              {/* Under a month of stock is what makes an SPR urgent. */}
              {Number(basis.monthsOfCover) < 1 ? (
                <StatusBadge
                  tone="warning"
                  className="h-auto max-w-full shrink whitespace-normal py-0.5 text-left"
                >
                  {t("spr.lowCover")}
                </StatusBadge>
              ) : null}
            </span>
          )}
        </Fact>
        {forAnOrder ? null : <AvailableStock basis={basis} />}
      </Group>
      {forAnOrder ? (
        <Group title={t("spr.thisOrder")}>
          <Fact label={t("spr.ordered")}>{formatQuantity(ordered)}</Fact>
          <AvailableStock basis={basis} />
          <Fact label={t("spr.shortfall")}>{formatQuantity(shortfall)}</Fact>
        </Group>
      ) : null}
    </div>
  );
}

/**
 * Who decides, as Spectra described it, then any limit or stand-in the setup
 * still holds. A row the setup does not hold is left out rather than shown as
 * "None". No single approver is named: any one of the three decides.
 */
export function ApproverFacts({ spr }: { spr: SprDetail }) {
  const { t } = useTranslation("workflows");
  const { setup } = spr.approver;
  const limit = (amount: string | null, unlimited: boolean) =>
    unlimited
      ? t("spr.unlimited")
      : amount
        ? `${t("spr.limited")}: ${money(amount, spr.currencyCode)}`
        : t("spr.noLimit");
  const noLimits =
    setup.unlimitedSalesApproval && setup.unlimitedPurchaseApproval;
  // Under the approver group, area 4's answer is the whole truth: who can decide
  // this one, already narrowed by any limits. The sample's single approver setup,
  // substitute and escalation describe the old chain, so they are left out.
  if (spr.approverGroup) {
    return (
      <dl className="grid gap-s2 sm:grid-cols-2">
        <Fact label={t("spr.decidedBy")}>{t("spr.anyOfThree")}</Fact>
        <Fact label={t("spr.groupNow")}>
          {spr.approverGroup.approvers.length > 0
            ? spr.approverGroup.approvers
                .map((approver) => approver.displayName)
                .join(", ")
            : t("spr.groupNobody", { reason: spr.approverGroup.reason ?? "" })}
        </Fact>
      </dl>
    );
  }
  return (
    <dl className="grid gap-s2 sm:grid-cols-2">
      <Fact label={t("spr.decidedBy")}>{t("spr.anyOfThree")}</Fact>
      {noLimits ? (
        <Fact label={t("spr.limits")}>{t("spr.noLimits")}</Fact>
      ) : (
        <>
          <Fact label={t("spr.salesLimit")}>
            {limit(
              setup.salesAmountApprovalLimit,
              setup.unlimitedSalesApproval,
            )}
          </Fact>
          <Fact label={t("spr.purchaseLimit")}>
            {limit(
              setup.purchaseAmountApprovalLimit,
              setup.unlimitedPurchaseApproval,
            )}
          </Fact>
        </>
      )}
      {spr.escalatesToName ? (
        <Fact label={t("spr.approverId")}>{spr.escalatesToName}</Fact>
      ) : null}
      {spr.substituteName ? (
        <Fact label={t("spr.substitute")}>{spr.substituteName}</Fact>
      ) : null}
    </dl>
  );
}

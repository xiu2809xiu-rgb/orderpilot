import type { OrderTimeline, SalesOrderDetail } from "@orderpilot/shared";
import { useEffect, useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AuditPackButton } from "@/features/audit-packs/AuditPackButton";
import { isPlaced } from "@/features/audit-packs/isPlaced";
import { useMayBuildPack } from "@/features/audit-packs/useMayBuildPack";
import { useSessionStore } from "@/stores/session";
import { ActivityTab } from "./ActivityTab";
import { ChecksTab } from "./ChecksTab";
import { DocumentsTab } from "./DocumentsTab";
import { documentsOf, hasCome, withFlow, withPending } from "./documentsModel";
import { LinesTab } from "./LinesTab";
import { MessagesPanel } from "./MessagesPanel";
import { isTab, tabsFor, type Tab } from "./orderTabList";
import { showSelectedTab } from "./showSelectedTab";
import { useOrderFlow } from "./useOrderFlow";
import { useChecksSummary } from "./useChecksSummary";
import { VersionsTab } from "./versions/VersionsTab";

/**
 * Lines, Documents, Checks, Messages (for a role that may read them), Activity
 * and Versions, each filled from the real data. The
 * tab is in the address (`tab=checks`), so a link opens the order on it. The
 * count beside a name is what its panel lists: lines, the documents the order
 * has (not the ones still to come), every check, and events. The Checks count
 * turns amber or red when one of them found a difference, or waits for a
 * document that is overdue. Messages and Versions have no count: it would need
 * the list fetched before the tab is opened. The open Documents tab has the
 * audit pack beside it: the papers in one file, of an order that was placed.
 */
export function OrderTabs({
  orderNo,
  detail,
  timeline,
  toConfirm,
  inWorkflow,
  typedHere,
}: {
  orderNo: string;
  detail: SalesOrderDetail | undefined;
  timeline: OrderTimeline;
  toConfirm: boolean;
  /** False for a draft or a void order, which the workflow does not know. */
  inWorkflow: boolean;
  /** A submitted order no team holds: it has no documents or checks to read. */
  typedHere: boolean;
}) {
  const { t } = useTranslation("directions-orders");
  const [params, setParams] = useSearchParams();
  // The workflow lists the documents received and still expected; a role that may not read it sees the ones the checks read.
  const flow = useOrderFlow(orderNo, inWorkflow).data?.data;
  // The documents tab invents a Customer PO row for an order, so an order with
  // no file of its own is given none and says so instead.
  const documents = typedHere
    ? []
    : withPending(
        withFlow(
          documentsOf(timeline.checks, { orderNo }),
          flow?.documents ?? [],
        ),
        flow,
      );
  // The demo PDFs print prices, so a role whose prices the server masks on this
  // page is not offered them, and the Checks tab covers its price checks by the
  // same test. Until the order has answered nothing is offered or shown.
  const amount = detail?.amount;
  const priceMask =
    amount && !amount.masked && amount.value !== null
      ? null
      : t(`mask.${amount?.reason ?? "price"}`);
  const tabs = tabsFor(useSessionStore((state) => state.session));
  const asked = params.get("tab");
  const tab: Tab = isTab(tabs, asked) ? asked : "lines";
  const mayPack = useMayBuildPack() && detail !== undefined && isPlaced(detail);
  const checksSummary = useChecksSummary(timeline.checks);
  const checksWordsId = useId();
  const tabRow = useRef<HTMLDivElement>(null);
  useEffect(() => {
    showSelectedTab(tabRow.current);
  }, [tab]);
  const counts: Partial<Record<Tab, number>> = {
    lines: detail?.lines.length ?? 0,
    documents: documents.filter(hasCome).length,
    activity: timeline.steps.length,
  };
  return (
    <Tabs
      value={tab}
      onValueChange={(next) => {
        const copy = new URLSearchParams(params);
        copy.set("tab", next);
        setParams(copy, { replace: true });
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-s2">
        <TabsList
          ref={tabRow}
          aria-label={t("order.tabs.label")}
          className="od-tabs"
        >
          {tabs.map((id) => (
            <TabsTrigger
              key={id}
              value={id}
              className="od-tab"
              aria-describedby={id === "checks" ? checksWordsId : undefined}
            >
              <span className="fs-14">{t(`order.tabs.${id}`)}</span>
              {/* An order the tracker does not know has no steps to count. */}
              {id === "checks" ? (
                <span
                  className="od-view-count numeral"
                  data-alert={checksSummary.tone ?? undefined}
                  title={checksSummary.words}
                >
                  {timeline.checks.length}
                </span>
              ) : counts[id] === undefined ||
                (id === "activity" && !inWorkflow) ? null : (
                <span className="od-view-count numeral">{counts[id]}</span>
              )}
            </TabsTrigger>
          ))}
        </TabsList>
        {tab === "documents" && mayPack ? (
          <AuditPackButton
            subject={{
              scope: { kind: "order", value: orderNo },
              name: orderNo,
            }}
          />
        ) : null}
      </div>
      {/* Read after the tab's name; kept out of it so the name stays "Checks 6". */}
      <span id={checksWordsId} hidden>
        {checksSummary.words}
      </span>
      <TabsContent value="lines">
        {detail ? (
          <LinesTab detail={detail} />
        ) : (
          <p className="fs-14 text-muted-foreground">{t("order.lines.none")}</p>
        )}
      </TabsContent>
      <TabsContent value="documents">
        <DocumentsTab
          documents={documents}
          orderNo={orderNo}
          externalDocumentNo={timeline.externalDocumentNo}
          toConfirm={toConfirm}
          priceMask={priceMask}
          typedHere={typedHere}
        />
      </TabsContent>
      <TabsContent value="checks">
        <ChecksTab
          orderNo={orderNo}
          checks={timeline.checks}
          priceMask={priceMask}
          typedHere={typedHere}
          currentPoVersionNo={detail?.poVersionNo ?? null}
        />
      </TabsContent>
      {tabs.includes("messages") ? (
        <TabsContent value="messages">
          <MessagesPanel orderNo={orderNo} />
        </TabsContent>
      ) : null}
      <TabsContent value="activity">
        <ActivityTab orderNo={orderNo} steps={timeline.steps} />
      </TabsContent>
      <TabsContent value="versions">
        <VersionsTab orderNo={orderNo} />
      </TabsContent>
    </Tabs>
  );
}

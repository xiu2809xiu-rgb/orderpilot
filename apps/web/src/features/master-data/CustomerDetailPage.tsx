import { FilePlus2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router";
import type { CustomerDetail } from "@orderpilot/shared";
import {
  BackToList,
  DemoBadge,
  maskedColumnReason,
  PageHeader,
} from "@/components/common";
import { Fold } from "@/components/parts/Fold";
import { AuditPackButton } from "@/features/audit-packs/AuditPackButton";
import { useMayBuildPack } from "@/features/audit-packs/useMayBuildPack";
import { useMasterDataCustomer } from "@/lib/api/generated/endpoints/master-data/master-data";
import { hasPermission, useSessionStore } from "@/stores/session";
import { CreditUsed } from "./CreditUsed";
import { customerFacts } from "./customerFacts";
import { customerLead } from "./customerLead";
import { customerOrderColumns } from "./customerOrderColumns";
import { LeadCard } from "./LeadCard";
import { KeyFacts } from "./pieces";
import { RecordFolds } from "./RecordFolds";
import { RecordList } from "./RecordList";
import { RecordNumber } from "./RecordNumber";
import { RecordSheet, RecordState } from "./RecordState";

/** Whether the person may enter an order, which gives the page its button. */
function useMayOrder(): boolean {
  return hasPermission(
    useSessionStore((state) => state.session),
    "orders.create",
  );
}

function CustomerRecord({ customer }: { customer: CustomerDetail }) {
  const { t } = useTranslation("master-data");
  const navigate = useNavigate();
  const mayOrder = useMayOrder();
  const mayPack = useMayBuildPack();
  // Both pages read the customer from their address, by number.
  const forCustomer = `?customer=${encodeURIComponent(customer.no)}`;
  const newOrder = `/orders/new${forCustomer}`;
  return (
    <RecordSheet>
      <BackToList to="/master-data/customers" label={t("customer.back")} />
      <PageHeader
        title={customer.name}
        meta={
          <>
            <RecordNumber no={customer.no} label={t("customer.numberLabel")} />
            <DemoBadge kind="mockBusinessCentral" />
          </>
        }
        actions={
          mayPack ? (
            <AuditPackButton
              subject={{
                scope: { kind: "customer", value: customer.no },
                name: customer.name,
              }}
            />
          ) : null
        }
        {...(mayOrder
          ? {
              primaryAction: {
                label: t("customer.newOrder"),
                icon: FilePlus2,
                href: newOrder,
                onRun: () => {
                  void navigate(newOrder);
                },
              },
            }
          : {})}
      />
      <LeadCard lead={customerLead(customer, t)}>
        <CreditUsed customer={customer} />
      </LeadCard>
      <RecordList
        title={t("customer.orders.title")}
        link={{
          to: `/orders${forCustomer}`,
          label: t("customer.orders.inOrders"),
        }}
        caption={t("customer.orders.caption")}
        columns={customerOrderColumns(
          t,
          maskedColumnReason(customer.orders.map((order) => order.amount)),
        )}
        rows={customer.orders}
        rowKey={(order) => order.orderNo}
        emptyText={t("customer.orders.empty")}
      />
      <RecordFolds>
        <Fold summary={t("customer.details.title")}>
          <KeyFacts facts={customerFacts(customer, t)} />
        </Fold>
      </RecordFolds>
    </RecordSheet>
  );
}

/**
 * One customer in three layers: what is late and the credit used, then its
 * orders in one list, then what few people need, folded away.
 */
export default function CustomerDetailPage() {
  const { t } = useTranslation("master-data");
  const { no = "" } = useParams();
  const query = useMasterDataCustomer(no);
  const buttons = [useMayBuildPack(), useMayOrder()].filter(Boolean).length;
  return (
    <RecordState
      query={query}
      shape={{
        buttons,
        sentence: 1,
        note: 2,
        under: "bar",
        rows: 1,
        folds: 1,
      }}
      back={
        <BackToList to="/master-data/customers" label={t("customer.back")} />
      }
      notFoundTitle={t("customer.notFoundTitle")}
      notFoundDescription={t("customer.notFoundDescription", { no })}
    >
      {() => query.data && <CustomerRecord customer={query.data.data} />}
    </RecordState>
  );
}

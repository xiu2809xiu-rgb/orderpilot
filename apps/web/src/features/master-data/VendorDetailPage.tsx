import { useTranslation } from "react-i18next";
import { useParams } from "react-router";
import type { VendorDetail } from "@orderpilot/shared";
import {
  BackToList,
  DemoBadge,
  MaskedMoney,
  maskedColumnReason,
  PageHeader,
} from "@/components/common";
import { Fold } from "@/components/parts/Fold";
import { AuditPackButton } from "@/features/audit-packs/AuditPackButton";
import { useMayBuildPack } from "@/features/audit-packs/useMayBuildPack";
import { useMasterDataVendor } from "@/lib/api/generated/endpoints/master-data/master-data";
import { LeadCard } from "./LeadCard";
import { paymentTermsLabel } from "./paymentTerms";
import { KeyFacts } from "./pieces";
import { RecordFolds } from "./RecordFolds";
import { RecordList } from "./RecordList";
import { RecordNumber } from "./RecordNumber";
import { RecordSheet, RecordState } from "./RecordState";
import { SideFigure } from "./SideFigure";
import { VendorBank } from "./VendorBank";
import { purchaseOrderColumns, purchaseOrderPhoneText } from "./vendorColumns";
import { VendorItems } from "./VendorItems";
import { vendorLead } from "./vendorLead";

function VendorRecord({ vendor }: { vendor: VendorDetail }) {
  const { t } = useTranslation("master-data");
  const mayPack = useMayBuildPack();
  const orders = vendor.openPurchaseOrders;
  return (
    <RecordSheet>
      <BackToList to="/master-data/vendors" label={t("vendor.back")} />
      <PageHeader
        title={vendor.name}
        meta={
          <>
            <RecordNumber no={vendor.no} label={t("vendor.numberLabel")} />
            <DemoBadge kind="mockBusinessCentral" />
          </>
        }
        actions={
          mayPack ? (
            <AuditPackButton
              subject={{
                scope: { kind: "vendor", value: vendor.no },
                name: vendor.name,
              }}
            />
          ) : null
        }
      />
      <LeadCard lead={vendorLead(vendor, t)}>
        <SideFigure
          label={t("vendor.owed")}
          value={<MaskedMoney field={vendor.balanceLcy} />}
        />
      </LeadCard>
      <RecordList
        title={t("vendor.orders.title")}
        caption={t("vendor.orders.caption")}
        columns={purchaseOrderColumns(
          t,
          orders.some((po) => po.sprRecordNo),
          maskedColumnReason(orders.map((po) => po.total)),
        )}
        rows={orders}
        rowKey={(po) => po.no}
        phoneText={purchaseOrderPhoneText(t)}
        emptyText={t("vendor.orders.empty")}
      />
      <RecordFolds>
        <VendorItems vendor={vendor} />
        <VendorBank accounts={vendor.bankAccounts} />
        <Fold summary={t("vendor.details.title")}>
          <KeyFacts
            facts={[
              {
                id: "terms",
                label: t("vendor.details.paymentTerms"),
                value: paymentTermsLabel(t, vendor.paymentTermsCode),
              },
              {
                id: "currency",
                label: t("vendor.details.currency"),
                value: vendor.currencyCode,
              },
            ]}
          />
        </Fold>
      </RecordFolds>
    </RecordSheet>
  );
}

/**
 * One vendor in three layers: what is late and what Spectra owes, then its open
 * purchase orders in one list, then its items, its bank accounts (masked by
 * role) and its terms, folded away.
 */
export default function VendorDetailPage() {
  const { t } = useTranslation("master-data");
  const { no = "" } = useParams();
  const query = useMasterDataVendor(no);
  const buttons = useMayBuildPack() ? 1 : 0;
  return (
    <RecordState
      query={query}
      shape={{ buttons, sentence: 2, note: 1, rows: 6, folds: 3 }}
      back={<BackToList to="/master-data/vendors" label={t("vendor.back")} />}
      notFoundTitle={t("vendor.notFoundTitle")}
      notFoundDescription={t("vendor.notFoundDescription", { no })}
    >
      {() => query.data && <VendorRecord vendor={query.data.data} />}
    </RecordState>
  );
}

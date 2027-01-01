import { useTranslation } from "react-i18next";
import { useParams } from "react-router";
import type { ItemDetail } from "@orderpilot/shared";
import { BackToList, DemoBadge, PageHeader } from "@/components/common";
import { Fold } from "@/components/parts/Fold";
import { useMasterDataItem } from "@/lib/api/generated/endpoints/master-data/master-data";
import { itemFacts } from "./itemFacts";
import { itemLead } from "./itemLead";
import { ItemOrders } from "./ItemOrders";
import { ItemSupply } from "./ItemSupply";
import { LeadCard } from "./LeadCard";
import { NextDelivery } from "./NextDelivery";
import { AvailableNow, KeyFacts } from "./pieces";
import { RecordFolds } from "./RecordFolds";
import { RecordNumber } from "./RecordNumber";
import { RecordSheet, RecordState } from "./RecordState";
import { StockSum } from "./StockSum";

function ItemRecord({ item }: { item: ItemDetail }) {
  const { t } = useTranslation("master-data");
  return (
    <RecordSheet>
      <BackToList to="/master-data/items" label={t("item.back")} />
      <PageHeader
        title={item.description}
        description={t("item.partLine", { partNumber: item.partNumber })}
        meta={
          <>
            <RecordNumber no={item.no} label={t("item.numberLabel")} />
            <AvailableNow item={item} />
            <DemoBadge kind="mockBusinessCentral" />
          </>
        }
      />
      <LeadCard lead={itemLead(item, t)}>
        <NextDelivery item={item} />
      </LeadCard>
      <ItemOrders lines={item.orderLines} />
      <RecordFolds>
        <StockSum item={item} />
        <ItemSupply item={item} />
        <Fold summary={t("item.details.title")}>
          <KeyFacts facts={itemFacts(item, t)} />
        </Fold>
      </RecordFolds>
    </RecordSheet>
  );
}

/**
 * One item in three layers: how long its stock lasts and when more arrives,
 * then the orders that need it in one list, then how its stock adds up, what is
 * on order and its price, folded away. Whether it is short stands by its name.
 */
export default function ItemDetailPage() {
  const { t } = useTranslation("master-data");
  const { no = "" } = useParams();
  const query = useMasterDataItem(no);
  return (
    <RecordState
      query={query}
      shape={{
        line: true,
        state: true,
        sentence: 2,
        note: 2,
        under: "note",
        rows: 1,
        folds: 3,
      }}
      back={<BackToList to="/master-data/items" label={t("item.back")} />}
      notFoundTitle={t("item.notFoundTitle")}
      notFoundDescription={t("item.notFoundDescription", { no })}
    >
      {() => query.data && <ItemRecord item={query.data.data} />}
    </RecordState>
  );
}

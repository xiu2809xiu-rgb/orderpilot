import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { formatDay } from "@/lib/format";
import { Amount } from "../Amount";
import type { OrderRow } from "../orderRow";

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="pk-fact">
      <dt className="fs-12 text-muted-foreground">{label}</dt>
      <dd className="fs-14">{children}</dd>
    </div>
  );
}

/** The three facts under the steps: what the order is worth, when it ships and the customer's own number for it. */
export function PeekFacts({ row }: { row: OrderRow }) {
  const { t } = useTranslation("directions-orders");
  return (
    <dl className="pk-facts">
      <Fact label={t("columns.value")}>
        <Amount field={row.amount} currency={row.currencyCode} />
      </Fact>
      <Fact label={t("columns.shipDate")}>
        <span className="numeral">
          {row.shipmentDate ? formatDay(row.shipmentDate) : t("cells.notSet")}
        </span>
      </Fact>
      <Fact label={t("columns.po")}>
        <span className="numeral">{row.externalDocumentNo}</span>
      </Fact>
    </dl>
  );
}

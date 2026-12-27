import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import type { VendorDetail } from "@orderpilot/shared";
import { Fold } from "@/components/parts/Fold";
import { RecordTable } from "./RecordTable";
import { suppliedItemColumns } from "./vendorColumns";
import "./record.css";

/** The items a vendor supplies, behind one line that says how many of them are short or low. */
export function VendorItems({ vendor }: { vendor: VendorDetail }) {
  const { t } = useTranslation("master-data");
  const { items } = vendor;
  const count = (availability: "short" | "low") =>
    items.filter((item) => item.availability === availability).length;
  const short = count("short");
  const low = count("low");
  const problems = [
    short > 0 ? t("vendor.items.short", { count: short }) : null,
    low > 0 ? t("vendor.items.low", { count: low }) : null,
  ].filter((words) => words !== null);
  const title = t("vendor.items.title", { count: items.length });
  return (
    <Fold
      summary={
        problems.length > 0
          ? t("vendor.items.withProblems", {
              title,
              problems: problems.join(", "),
            })
          : title
      }
    >
      <div className="rec-fold-parts">
        {items.length > 0 ? (
          <Link
            to={`/master-data/items?vendor=${encodeURIComponent(vendor.no)}`}
            className="rec-link"
          >
            {t("vendor.items.inItems")}
          </Link>
        ) : null}
        <RecordTable
          caption={t("vendor.items.caption")}
          columns={suppliedItemColumns(t)}
          rows={items}
          rowKey={(item) => item.no}
          emptyText={t("vendor.items.empty")}
        />
      </div>
    </Fold>
  );
}

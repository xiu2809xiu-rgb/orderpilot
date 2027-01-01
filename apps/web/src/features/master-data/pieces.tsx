import { CircleAlert, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type {
  ItemAvailability,
  ItemRow,
  MaskedField,
} from "@orderpilot/shared";
import {
  MaskedValue,
  StatusChip,
  type StatusFamily,
} from "@/components/common";
import { formatQuantity } from "@/lib/format";
import { cn } from "@/lib/utils";

const COUNTRY_NAMES = new Intl.DisplayNames(["en"], { type: "region" });

/** "India" from "IN". */
export function countryName(code: string): string {
  return COUNTRY_NAMES.of(code) ?? code;
}

/** A bank detail or other text the server may have masked. Codes read best in mono, names do not. */
export function MaskedText({
  field,
  mono = true,
}: {
  field: MaskedField;
  mono?: boolean;
}) {
  if (field.masked || field.value === null) {
    return <MaskedValue masked reason={field.reason ?? "role"} />;
  }
  return <span className={mono ? "font-mono" : undefined}>{field.value}</span>;
}

type StockFigures = Pick<
  ItemRow,
  "availability" | "availableStock" | "inventory"
>;

/** Goods on order count as available, so with none on hand they are all of it. */
const allOnOrder = ({ availableStock, inventory }: StockFigures) =>
  Number(inventory) <= 0 && Number(availableStock) > 0;

/** What an item's mark says: OK only when some of its stock is on hand. */
export const stockMark = (item: StockFigures) =>
  item.availability === "ok" && allOnOrder(item)
    ? "onOrder"
    : item.availability;

// Short is blocked, low is waiting for the next purchase, ok is ready to
// promise. Goods that are all on order are none of these, and get no tick.
const MARK_FAMILY: Record<
  ReturnType<typeof stockMark>,
  StatusFamily | undefined
> = {
  short: "blocked",
  low: "waiting",
  ok: "ready",
  onOrder: undefined,
};

export function AvailabilityBadge({ item }: { item: StockFigures }) {
  const { t } = useTranslation("master-data");
  const mark = stockMark(item);
  return (
    <StatusChip family={MARK_FAMILY[mark]}>
      {t(`availability.${mark}`)}
    </StatusChip>
  );
}

/** The same mark beside an item's name, with how much of it is available. */
export function AvailableNow({ item }: { item: StockFigures }) {
  const { t } = useTranslation("master-data");
  const available = formatQuantity(item.availableStock);
  return (
    <StatusChip family={MARK_FAMILY[stockMark(item)]}>
      {t(`item.availableNow.${item.availability}`, {
        stock: allOnOrder(item)
          ? t("item.availableNow.allOnOrder", { available })
          : t("item.availableNow.stock", { available }),
      })}
    </StatusChip>
  );
}

/** Available stock in a table: the figure, with a word and an icon when short or low. */
export function AvailableFigure({
  value,
  availability,
}: {
  value: string;
  availability: ItemAvailability;
}) {
  const { t } = useTranslation("master-data");
  if (availability === "ok") return formatQuantity(value);
  const short = availability === "short";
  const Icon = short ? CircleAlert : TriangleAlert;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 font-medium",
        short ? "text-destructive" : "text-warning",
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      <span className="text-xs">{t(`availability.${availability}`)}</span>
      <span>{formatQuantity(value)}</span>
    </span>
  );
}

export interface KeyFact {
  id: string;
  label: string;
  value: ReactNode;
  /** Long text, such as an address: it spans two columns and wraps instead of being cut. */
  wrap?: boolean;
}

/** Facts of a record that few people need, label over value as on the order page. */
export function KeyFacts({ facts }: { facts: readonly KeyFact[] }) {
  return (
    <dl className="rec-facts">
      {facts.map((fact) => (
        <div
          key={fact.id}
          className="rec-fact"
          data-wide={fact.wrap === true ? "" : undefined}
        >
          <dt>{fact.label}</dt>
          <dd className={fact.wrap ? "break-words" : "truncate"}>
            {fact.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

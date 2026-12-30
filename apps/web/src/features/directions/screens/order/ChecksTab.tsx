import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import type { CheckResult } from "@orderpilot/shared";
import {
  ArrowLeftRight,
  ChevronDown,
  CircleCheck,
  Hourglass,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { ScrollRegion } from "@/components/common";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/kit/Badge";
import { StatusChip } from "@/components/kit/StatusChip";
import { EmptyState } from "@/components/parts/EmptyState";
import { MaskedValue } from "@/components/parts/MaskedValue";
import { UPLOAD_PATH, useUploadEntry } from "@/app/shell/demoParts";
import { formatMoney } from "@/lib/format";
import { CheckPoVersion } from "./CheckPoVersion";
import { OrderMatches } from "./OrderMatches";
import { checkKind } from "./checkKind";
import { isPriceCheck, printsMoney } from "./priceChecks";

/** "USD 90.48": the currency a small muted prefix, as every money figure prints. */
function Money({ value }: { value: string }) {
  const [currency = "", figure = ""] = formatMoney(value).split(" ");
  return (
    <span className="numeral od-amount">
      <span className="od-cur">{currency}</span> {figure}
    </span>
  );
}

const OUTCOME_ICON = {
  pass: CircleCheck,
  fail: TriangleAlert,
  pending: Hourglass,
  overdue: TriangleAlert,
} as const;

/** A check's title, when it names the two documents it compares by number. */
function PairTitle({ pair }: { pair: NonNullable<CheckResult["pair"]> }) {
  return (
    <span className="od-check-pair">
      <span className="od-check-pair-doc">
        {pair.from.label}
        {pair.from.number ? (
          <Badge variant="outline" className="numeral od-check-doc-no">
            {pair.from.number}
          </Badge>
        ) : null}
      </span>
      <ArrowLeftRight aria-hidden="true" className="od-check-pair-arrow" />
      <span className="od-check-pair-doc">
        {pair.to.label}
        {pair.to.number ? (
          <Badge variant="outline" className="numeral od-check-doc-no">
            {pair.to.number}
          </Badge>
        ) : null}
      </span>
    </span>
  );
}

/**
 * The box a check's table scrolls in on a narrow screen, so that a person with
 * a keyboard reaches its last column too. It is named after what is compared.
 */
function TableBox({
  check,
  children,
}: {
  check: CheckResult;
  children: ReactNode;
}) {
  const { t } = useTranslation("directions-orders");
  return (
    <ScrollRegion
      label={
        check.pair
          ? t("detail.checks.table", {
              from: check.pair.from.label,
              to: check.pair.to.label,
            })
          : check.ruleLabel
      }
    >
      {children}
    </ScrollRegion>
  );
}

/** One row of a document cross-check's line table, item against item. */
function LineRow({
  line,
  showQuantity,
  showPrice,
  hidden,
  priceMask,
}: {
  line: NonNullable<CheckResult["lines"]>[number];
  showQuantity: boolean;
  showPrice: boolean;
  hidden: boolean;
  priceMask: string | null;
}) {
  const { t } = useTranslation("directions-orders");
  const quantity = (value: string | null, differs: boolean) => {
    if (value === null) return null;
    if (hidden) return <MaskedValue masked reason={priceMask} />;
    return (
      <span
        className={differs ? "numeral text-warning font-semibold" : "numeral"}
      >
        {value}
      </span>
    );
  };
  const price = (value: string | null, differs: boolean) => {
    if (value === null) return null;
    // A price cell is money whatever the check is called, so a masked role
    // never reads one: the cover does not wait for the check to say "price".
    if (priceMask !== null) return <MaskedValue masked reason={priceMask} />;
    return (
      <span className={differs ? "text-warning font-semibold" : undefined}>
        <Money value={value} />
      </span>
    );
  };
  // Only the one side that differs from the PO's own value is called out: a
  // quantity that still matches keeps its plain weight even on a line a
  // price alone has failed.
  const itemDiffers =
    line.toItemNo !== line.fromItemNo ||
    line.toDescription !== line.fromDescription;
  const quantityDiffers =
    line.toQuantity !== null &&
    Number(line.toQuantity) !== Number(line.fromQuantity);
  const priceDiffers =
    line.toPrice !== null && Number(line.toPrice) !== Number(line.fromPrice);
  return (
    <TableRow data-outcome={line.matched ? "pass" : "fail"}>
      <TableCell className="od-check-item-cell">
        <span className="od-check-item-name">{line.fromDescription}</span>
        <span className="numeral od-check-item-no">{line.fromItemNo}</span>
      </TableCell>
      <TableCell className="od-check-item-cell">
        <span
          className={
            itemDiffers
              ? "od-check-item-name text-warning font-semibold"
              : "od-check-item-name"
          }
        >
          {line.toDescription}
        </span>
        <span
          className={
            itemDiffers
              ? "numeral od-check-item-no text-warning font-semibold"
              : "numeral od-check-item-no"
          }
        >
          {line.toItemNo}
        </span>
      </TableCell>
      {showQuantity ? (
        <>
          <TableCell>{quantity(line.fromQuantity, false)}</TableCell>
          <TableCell>{quantity(line.toQuantity, quantityDiffers)}</TableCell>
        </>
      ) : null}
      {showPrice ? (
        <>
          <TableCell>{price(line.fromPrice, false)}</TableCell>
          <TableCell>{price(line.toPrice, priceDiffers)}</TableCell>
        </>
      ) : null}
      <TableCell
        className={line.matched ? "text-success" : "text-warning font-semibold"}
        data-outcome={line.matched ? "pass" : "fail"}
      >
        {line.matched
          ? t("detail.checks.lineMatch")
          : (line.action ?? t("detail.checks.lineMismatch"))}
      </TableCell>
    </TableRow>
  );
}

/**
 * The item-by-item table a document cross-check shows in place of a single
 * result row. `lineValue: "amount"` (a check that compares what two
 * documents bill, not what they ship) prints only the money column; every
 * other check prints the quantity column, and the money one too where a line
 * carries a price.
 */
function LineTable({
  check,
  priceMask,
}: {
  check: CheckResult;
  priceMask: string | null;
}) {
  const { t } = useTranslation("directions-orders");
  const lines = check.lines ?? [];
  const pair = check.pair;
  const mode = check.lineValue ?? "qtyPrice";
  const showQuantity = mode === "qtyPrice";
  const showPrice =
    mode !== "qtyPrice" || lines.some((line) => line.fromPrice !== null);
  const valueKey = mode === "amount" ? "amount" : "price";
  const hidden = priceMask !== null && isPriceCheck(check);
  const fromShort = pair?.from.shortLabel ?? "";
  const toShort = pair?.to.shortLabel ?? "";
  return (
    <TableBox check={check}>
      <Table className="od-table od-check-table">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead scope="col">
              {t("detail.checks.item", { doc: fromShort })}
            </TableHead>
            <TableHead scope="col">
              {t("detail.checks.item", { doc: toShort })}
            </TableHead>
            {showQuantity ? (
              <>
                <TableHead scope="col">
                  {t("detail.checks.qty", { doc: fromShort })}
                </TableHead>
                <TableHead scope="col">
                  {t("detail.checks.qty", { doc: toShort })}
                </TableHead>
              </>
            ) : null}
            {showPrice ? (
              <>
                <TableHead scope="col">
                  {t(`detail.checks.${valueKey}`, { doc: fromShort })}
                </TableHead>
                <TableHead scope="col">
                  {t(`detail.checks.${valueKey}`, { doc: toShort })}
                </TableHead>
              </>
            ) : null}
            <TableHead scope="col">{t("detail.checks.result")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.map((line) => (
            <LineRow
              key={line.fromItemNo}
              line={line}
              showQuantity={showQuantity}
              showPrice={showPrice}
              hidden={hidden}
              priceMask={priceMask}
            />
          ))}
        </TableBody>
      </Table>
    </TableBox>
  );
}

/**
 * The field-by-field table a check that compares two documents (or a
 * document against a system of record) by what each prints, not by item,
 * shows. `fieldColumns` overrides the three headings, for a check whose
 * rows are not "Field" at all, such as live inventory's "SKU & Item".
 */
function FieldTable({
  check,
  priceMask,
}: {
  check: CheckResult;
  priceMask: string | null;
}) {
  const { t } = useTranslation("directions-orders");
  const fields = check.fields ?? [];
  // For a role whose prices are masked: every value of a price check, and any
  // value that prints money in another check (see `Result`).
  const covered = priceMask !== null && isPriceCheck(check);
  const value = (text: string) =>
    priceMask !== null && (covered || printsMoney(text)) ? (
      <MaskedValue masked reason={priceMask} />
    ) : (
      text
    );
  const pair = check.pair;
  const columns = check.fieldColumns;
  const labelHeader = columns?.label ?? t("detail.checks.field");
  const fromHeader =
    columns?.from ??
    t("detail.checks.onDoc", {
      doc: pair?.from.number ?? pair?.from.label ?? "",
    });
  const toHeader =
    columns?.to ??
    t("detail.checks.onDoc", {
      doc: pair?.to.number ?? pair?.to.label ?? "",
    });
  return (
    <TableBox check={check}>
      <Table className="od-table od-check-table">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead scope="col">{labelHeader}</TableHead>
            <TableHead scope="col">{fromHeader}</TableHead>
            <TableHead scope="col">{toHeader}</TableHead>
            <TableHead scope="col">{t("detail.checks.result")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {fields.map((field) => (
            <TableRow
              key={field.label}
              data-outcome={field.matched ? "pass" : "fail"}
            >
              <TableCell
                className={field.itemNo ? "od-check-item-cell" : "font-medium"}
              >
                {field.itemNo ? (
                  <>
                    <span className="od-check-item-name">{field.label}</span>
                    <span className="numeral od-check-item-no">
                      {field.itemNo}
                    </span>
                  </>
                ) : (
                  field.label
                )}
              </TableCell>
              <TableCell>{value(field.fromValue)}</TableCell>
              <TableCell
                className={
                  field.matched ? undefined : "text-warning font-semibold"
                }
              >
                {value(field.toValue)}
              </TableCell>
              <TableCell
                className={
                  field.matched ? "text-success" : "text-warning font-semibold"
                }
                data-outcome={field.matched ? "pass" : "fail"}
              >
                {field.resultLabel ??
                  (field.matched
                    ? t("detail.checks.lineMatch")
                    : (field.action ?? t("detail.checks.lineMismatch")))}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableBox>
  );
}

/** The single expected/found/tolerance row a check with no line table falls back to. */
function LegacyTable({
  check,
  priceMask,
}: {
  check: CheckResult;
  priceMask: string | null;
}) {
  const { t } = useTranslation("directions-orders");
  const hidden = priceMask !== null && isPriceCheck(check);
  const figure = (value: string) =>
    hidden || (priceMask !== null && printsMoney(value)) ? (
      <MaskedValue masked reason={priceMask} />
    ) : (
      <span className="numeral">{value}</span>
    );
  return (
    <>
      <TableBox check={check}>
        <table className="od-check-legacy-table fs-14">
          <thead>
            <tr>
              <th scope="col">{t("detail.checks.expected")}</th>
              <th scope="col">{t("detail.checks.found")}</th>
              <th scope="col">{t("detail.checks.tolerance")}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{figure(check.expected)}</td>
              <td>{figure(check.actual)}</td>
              <td>
                {check.tolerance.label}: {figure(check.tolerance.value)}
              </td>
            </tr>
          </tbody>
        </table>
      </TableBox>
      {check.evidence.length > 0 ? (
        // Only the document and the place are listed, never the value read there.
        <p className="fs-14 text-muted-foreground">
          {t("detail.checks.evidence")}:{" "}
          {check.evidence
            .map(
              (e) =>
                `${e.documentType.replaceAll("_", " ").toLowerCase()}, ${e.location}`,
            )
            .join("; ")}
        </p>
      ) : null}
    </>
  );
}

/**
 * One line under a failed document cross-check's title: the two sides' own
 * values, with the one that differs called out, and a short note of which
 * item and field.
 */
function MismatchLine({
  mismatch,
}: {
  mismatch: NonNullable<CheckResult["mismatches"]>[number];
}) {
  const money = mismatch.unit === "money";
  return (
    <p className="fs-14 od-check-summary od-check-mismatch">
      <span className="text-muted-foreground">{mismatch.fromLabel}: </span>
      <span className={money ? "font-semibold" : "numeral font-semibold"}>
        {money ? <Money value={mismatch.fromValue} /> : mismatch.fromValue}
      </span>
      <span aria-hidden="true" className="od-check-mismatch-sign">
        {"\u2260"}
      </span>
      <span className="text-muted-foreground">{mismatch.toLabel}: </span>
      <span
        className={
          money
            ? "font-semibold text-warning"
            : "numeral font-semibold text-warning"
        }
      >
        {money ? <Money value={mismatch.toValue} /> : mismatch.toValue}
      </span>
      <span className="text-muted-foreground">
        {" "}
        {"\u00b7"} {mismatch.note}
      </span>
    </p>
  );
}

/**
 * How many of a long list of notes this one line names before it stops and
 * says "and N more": enough to be useful, short enough that the line never
 * grows past a card's own width, whatever the count.
 */
const MISMATCH_NOTES_SHOWN = 3;

/**
 * Every mismatch under a failed document cross-check's title. One line names
 * it in full, the way the title line always has. More than one would not fit
 * a card's one line, so the card instead says how many there are and what
 * the first few are, in the detail line's own order, with the rest folded
 * into "and N more": the full list, one row each, is still in the table
 * below, this line is only ever a count and a sample of it.
 */
function MismatchLines({
  mismatches,
  hideFigures,
}: {
  mismatches: NonNullable<CheckResult["mismatches"]>;
  /** The line of a single mismatch prints both values: for a role that may not see them it becomes the count and the note. */
  hideFigures: boolean;
}) {
  const { t } = useTranslation("directions-orders");
  if (mismatches.length === 1 && !hideFigures) {
    const [only] = mismatches;
    return only ? <MismatchLine mismatch={only} /> : null;
  }
  const shown = mismatches.slice(0, MISMATCH_NOTES_SHOWN);
  const more = mismatches.length - shown.length;
  const notes = shown.map((mismatch) => mismatch.note).join("; ");
  return (
    <p className="fs-14 od-check-summary od-check-mismatch">
      <span className="font-semibold text-warning">
        {t("detail.checks.mismatchCount", { count: mismatches.length })}
      </span>
      <span className="text-muted-foreground">
        {t(
          more > 0
            ? "detail.checks.mismatchNotesMore"
            : "detail.checks.mismatchNotes",
          { notes, more },
        )}
      </span>
    </p>
  );
}

/**
 * One check, as a card: its name (or, for a document cross-check, the two
 * documents it compares) on the left, its outcome chip on the right, and
 * either a "Details" disclosure or, while a document it needs has not come
 * and this role may upload one, an upload button in its place. A role with
 * no upload permission sees the chip alone: offering an action nobody but
 * someone who can use it would see it as broken, not as an invitation.
 * Details opens by default only when the check found a problem: a pass is
 * already said by its chip and summary, so its table stays folded until
 * asked for; a fail, a pending copy or an overdue document opens straight
 * away, so what wants attention is on screen without a click.
 */
function Result({
  check,
  priceMask,
  currentPoVersionNo,
}: {
  check: CheckResult;
  priceMask: string | null;
  /** The PO version the order is at now, for the line that says which one a check ran on. */
  currentPoVersionNo: number | null;
}) {
  const { t } = useTranslation("directions-orders");
  const canUpload = useUploadEntry();
  const [open, setOpen] = useState(check.outcome !== "pass");
  const Icon = OUTCOME_ICON[check.outcome];
  const kind = checkKind(check);
  // The cover of a role whose prices are masked (#457). It is a cover on this
  // page and not the control: the tracker sends every figure to every role
  // (#291), and until the server masks them this page does not draw what its
  // own Value card hides. A price check loses every figure; any other check
  // loses the texts that print money.
  const masked = priceMask !== null;
  const covered = masked && isPriceCheck(check);
  const summaryHidden = masked && (covered || printsMoney(check.summary));
  const mismatchFiguresHidden =
    masked &&
    (covered ||
      (check.mismatches ?? []).some(
        (mismatch) =>
          mismatch.unit === "money" ||
          printsMoney(mismatch.fromValue) ||
          printsMoney(mismatch.toValue),
      ));
  const label = check.statusLabel ?? t(`detail.checks.${check.outcome}`);
  const panelId = `od-check-panel-${check.id}`;
  const summaryTone =
    check.outcome === "overdue"
      ? "danger"
      : check.outcome === "pending"
        ? "warning"
        : undefined;
  return (
    <li className="od-check" data-outcome={check.outcome}>
      <div className="od-check-head">
        <div className="od-check-title-col">
          <h3 className="fs-14 font-semibold text-foreground od-check-title">
            {check.pair ? <PairTitle pair={check.pair} /> : check.ruleLabel}
          </h3>
          {check.mismatches && check.mismatches.length > 0 ? (
            <MismatchLines
              mismatches={check.mismatches}
              hideFigures={mismatchFiguresHidden}
            />
          ) : check.summary ? (
            <p className="fs-14 od-check-summary" data-tone={summaryTone}>
              {summaryHidden ? (
                <MaskedValue masked reason={priceMask} />
              ) : (
                check.summary
              )}
            </p>
          ) : null}
          <CheckPoVersion
            check={check}
            currentPoVersionNo={currentPoVersionNo}
          />
        </div>
        <div className="od-check-actions">
          <StatusChip kind={kind} icon={Icon}>
            {label}
          </StatusChip>
          {check.upload ? (
            canUpload ? (
              <Button asChild size="sm" className="od-check-upload">
                <Link to={UPLOAD_PATH}>{check.upload.label}</Link>
              </Button>
            ) : null
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-expanded={open}
              aria-controls={panelId}
              onClick={() => {
                setOpen((value) => !value);
              }}
            >
              {t("detail.checks.details")}
              <ChevronDown className="od-check-chevron" data-open={open} />
            </Button>
          )}
        </div>
      </div>
      {check.upload ? null : (
        <div
          id={panelId}
          className="od-check-body"
          data-open={open}
          // Closed, the table is still in the markup (so a screen reader
          // never meets a check with no evidence) but takes no tab stop and
          // is never read: the same thing `hidden` did, kept here only
          // because `hidden` cannot also collapse its height with a
          // transition.
          inert={!open}
        >
          <div className="od-check-body-inner">
            {check.fields && check.fields.length > 0 ? (
              <FieldTable check={check} priceMask={priceMask} />
            ) : check.lines && check.lines.length > 0 ? (
              <LineTable check={check} priceMask={priceMask} />
            ) : (
              <LegacyTable check={check} priceMask={priceMask} />
            )}
          </div>
        </div>
      )}
    </li>
  );
}

/**
 * What the rules found on this order: each check with what was expected, what
 * was found, the tolerance and the evidence. A check in the
 * "business-central-verification" group compares the order against Business
 * Central's own master data (the customer record, the item catalogue and
 * live inventory); one in "document-cross-check" compares two documents, by number
 * and, where the data has it, item by item. Each group sits under its own
 * heading, after the document cross-checks, the rest stay a flat list. Below
 * them all, always, sits the matches section (`OrderMatches`): a lookup of the
 * customer and each item on Business Central numbers, with its own request and
 * its own states, and no part in a check's count or tone. For a
 * role whose prices are masked, a price check shows the mask in place of its
 * figures (see `Result`).
 */
export function ChecksTab({
  orderNo,
  checks,
  priceMask,
  typedHere,
  currentPoVersionNo,
}: {
  orderNo: string;
  checks: readonly CheckResult[];
  /** Why the order's amount is masked for this role, or null when it may see prices. */
  priceMask: string | null;
  /** The order was typed in here: no document of it is read, so no check runs. */
  typedHere: boolean;
  /** The PO version the order is at now, or null when it has none (a sample, a draft). */
  currentPoVersionNo: number | null;
}) {
  const { t } = useTranslation("directions-orders");
  // No check has run on any PO version of an order typed in here, so the empty
  // state says that and not only the order, once it has more than one.
  const versioned = currentPoVersionNo !== null && currentPoVersionNo > 1;
  const businessCentralChecks = checks.filter(
    (check) => check.group === "business-central-verification",
  );
  const documentCrossChecks = checks.filter(
    (check) => check.group === "document-cross-check",
  );
  const otherChecks = checks.filter(
    (check) =>
      check.group !== "document-cross-check" &&
      check.group !== "business-central-verification",
  );
  return (
    <div className="od-checks">
      {checks.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title={t(
            `order.checks.${typedHere ? "typedHereTitle" : "emptyTitle"}`,
          )}
          description={t(
            `order.checks.${
              typedHere
                ? versioned
                  ? "typedHereVersionsBody"
                  : "typedHereBody"
                : "emptyBody"
            }`,
          )}
        />
      ) : (
        <>
          {otherChecks.length > 0 ? (
            <ul className="od-check-list">
              {otherChecks.map((check) => (
                <Result
                  key={check.id}
                  check={check}
                  priceMask={priceMask}
                  currentPoVersionNo={currentPoVersionNo}
                />
              ))}
            </ul>
          ) : null}
          {documentCrossChecks.length > 0 ? (
            <section aria-labelledby="od-document-cross-checks">
              <h3
                id="od-document-cross-checks"
                className="fs-14 font-semibold od-checks-group-title"
              >
                {t("order.checks.documentCrossChecks")}
              </h3>
              <ul className="od-check-list">
                {documentCrossChecks.map((check) => (
                  <Result
                    key={check.id}
                    check={check}
                    priceMask={priceMask}
                    currentPoVersionNo={currentPoVersionNo}
                  />
                ))}
              </ul>
            </section>
          ) : null}
          {businessCentralChecks.length > 0 ? (
            <section aria-labelledby="od-business-central-verification">
              <h3
                id="od-business-central-verification"
                className="fs-14 font-semibold od-checks-group-title"
              >
                {t("order.checks.businessCentralVerification")}
              </h3>
              <ul className="od-check-list">
                {businessCentralChecks.map((check) => (
                  <Result
                    key={check.id}
                    check={check}
                    priceMask={priceMask}
                    currentPoVersionNo={currentPoVersionNo}
                  />
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
      <OrderMatches orderNo={orderNo} />
    </div>
  );
}

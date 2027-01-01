import type { CheckException, MaskedField } from "@orderpilot/shared";
import { MaskedValue } from "@/components/common";
import { Badge } from "@/components/ui/badge";
import { formatDay } from "@/lib/format";
import { checkLabelOf } from "./checkLabels";

/** An item's own number, such as "I-0074", read out of a summary sentence. */
const ITEM_NO_PATTERN = /\b([A-Z]{1,3}-\d{2,})\b/;

// Exceptions do not carry chipKind, so keep the current blocking rules here.
const BLOCKING_RULE_IDS = new Set([
  "mock.bc.customer-record",
  "mock.doc.pl-awb",
  "mock.sample-awb-due",
]);

/** "$92.28" from "92.28": every amount here is in USD. */
function money(value: string): string {
  return value.startsWith("$") ? value : `$${value}`;
}

/** A value the person may see, or null where the server masked it for their role (#291). */
function shown(field: MaskedField): string | null {
  return field.masked ? null : field.value;
}

/** Both values of a comparison, or null when the server masked either one. */
function pairOf(
  row: CheckException,
): { expected: string; actual: string } | null {
  const expected = shown(row.expected);
  const actual = shown(row.actual);
  return expected === null || actual === null ? null : { expected, actual };
}

/**
 * Splits a summary written as "<subject>: <detail>", such as
 * "Item I-0074: the packing list says 18, the PO says 20". A summary with no
 * colon has no detail line of its own, so the whole sentence is the subject.
 */
function splitSummary(summary: string): { subject: string; detail: string } {
  const colon = summary.indexOf(":");
  if (colon === -1) return { subject: summary, detail: "" };
  return {
    subject: summary.slice(0, colon).trim(),
    detail: summary.slice(colon + 1).trim(),
  };
}

/**
 * The left side of the discrepancy cell: the subject (an item's number, or
 * the shipping document) on its own line, and the exact comparison, in the
 * check's own wording, under it. A rule this does not recognise falls back
 * to splitting the summary sentence on its first colon, so a new check still
 * shows something sensible before its own formatting is added here. Where
 * the server masked a value it needs, the comparison is the summary's own
 * words, which name no figure (#291).
 */
function subjectAndDetailOf(
  row: CheckException,
  expectedLabel: string,
  actualLabel: string,
): { subject: string; detail: string } {
  const check = checkLabelOf(row.ruleLabel);
  const worded = splitSummary(row.summary);
  if (check === "AWB / BL upload deadline") {
    const due = shown(row.expected);
    return {
      subject: "Bill of lading",
      detail: due === null ? worded.detail : `Due ${formatDay(due)}`,
    };
  }
  const pair = pairOf(row);
  const itemNo = ITEM_NO_PATTERN.exec(row.summary)?.[1];
  const subject = itemNo ? `Item ${itemNo}` : worded.subject;
  if (check === "PL vs PO") {
    return {
      subject,
      detail: pair
        ? `PL: ${pair.actual} \u00b7 PO: ${pair.expected}`
        : worded.detail,
    };
  }
  if (check === "PI vs PO") {
    return {
      subject,
      detail: pair
        ? `PI: ${money(pair.actual)} \u00b7 PO: ${money(pair.expected)}`
        : worded.detail,
    };
  }
  return {
    subject: worded.subject,
    detail:
      worded.detail ||
      (pair
        ? `${expectedLabel}: ${pair.expected} \u00b7 ${actualLabel}: ${pair.actual}`
        : ""),
  };
}

/**
 * The unit a tolerance measures in, read from its label's own parenthetical,
 * such as "units" from "Quantity difference (units)". A label with none
 * gives no unit, and the variance is shown on its own.
 */
function unitOf(toleranceLabel: string): string | null {
  const [, unit] = /\(([^)]+)\)\s*$/.exec(toleranceLabel) ?? [];
  return unit ? unit.trim() : null;
}

/** A unit stays plural for every count but one, where its trailing "s" drops. */
function pluralize(unit: string, amount: number): string {
  if (Math.abs(amount) !== 1 || !unit.endsWith("s")) return unit;
  return unit.slice(0, -1);
}

/**
 * Drops a trailing "than the PO" (or "than the PO's quantity", and the
 * like): the comparison line right above the pill already names the PO, so
 * the pill itself only needs the count and its direction.
 */
function shortenVariance(text: string): string {
  return text.replace(/\s+than the po\b.*$/i, "").trim();
}

/**
 * The variance pill's own short text: "2 units fewer" for a numeric
 * difference whose tolerance names a unit, and the difference as given for
 * everything else, such as "2 days late" or "+$1.50 / unit", which already
 * come worded that way.
 */
function varianceOf(difference: string, toleranceLabel: string): string {
  const amount = Number(difference);
  if (!Number.isFinite(amount)) return shortenVariance(difference);
  const unit = unitOf(toleranceLabel);
  if (!unit) return shortenVariance(difference);
  const absolute = Math.abs(amount);
  const count = String(absolute);
  return `${count} ${pluralize(unit, absolute)} ${amount < 0 ? "fewer" : "more"}`;
}

/**
 * The exceptions queue's merged discrepancy cell: the impact shares the
 * subject line, with the exact comparison and variance below. A variance the
 * server masked for the person's role is the mask with its reason in the
 * pill's place (#291).
 */
export function DiscrepancyCell({
  row,
  expectedLabel,
  actualLabel,
  blockingLabel,
  warningLabel,
}: {
  row: CheckException;
  expectedLabel: string;
  actualLabel: string;
  blockingLabel: string;
  warningLabel: string;
}) {
  const { subject, detail } = subjectAndDetailOf(
    row,
    expectedLabel,
    actualLabel,
  );
  const difference = shown(row.difference);
  const blocks = BLOCKING_RULE_IDS.has(row.ruleId);
  const impactLabel = blocks ? blockingLabel : warningLabel;
  const impactTone = blocks ? "text-destructive" : "text-warning";

  return (
    <div className="w-full min-w-0">
      <div className="flex min-w-0 items-center gap-s2">
        <p className="min-w-0 truncate font-bold text-foreground">{subject}</p>
        <Badge variant="outline" className={`shrink-0 px-1 py-0 ${impactTone}`}>
          {impactLabel}
        </Badge>
      </div>
      <div className="flex min-w-0 items-center gap-s2">
        <p className="min-w-0 truncate text-xs text-muted-foreground">
          {detail}
        </p>
        {difference === null ? (
          <span className="ml-auto shrink-0">
            <MaskedValue masked reason={row.difference.reason ?? "role"} />
          </span>
        ) : (
          <Badge
            variant="outline"
            className="ml-auto shrink-0 font-mono tabular-nums"
          >
            {varianceOf(difference, row.tolerance.label)}
          </Badge>
        )}
      </div>
    </div>
  );
}

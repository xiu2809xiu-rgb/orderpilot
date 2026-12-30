import type { TFunction } from "i18next";
import { heldAtOf } from "../heldAt";
import {
  ALL_DONE,
  isInFlowHere,
  isTypedHere,
  stageWordKey,
  type OrderRow,
} from "../orderRow";
import { shortSentence } from "../stockText";

/** What the side panel says first about an order. */
export interface PeekLead {
  /** The one sentence in big text. */
  sentence: string;
  /** The words of the sentence that say how late the order is, for the panel to colour. */
  late: string | null;
  /** At most two quiet lines under it, each with something the sentence does not say. */
  notes: string[];
}

/**
 * The statuses whose own words say what is wrong. Such an order has one open
 * exception for that same problem, so the count is said only past the first.
 */
const NAMES_THE_PROBLEM: ReadonlySet<string> = new Set([
  "sample-packing-list-mismatch",
  "sample-short-stock",
  "sample-awb-overdue",
]);

/**
 * The problem of an order in one sentence, and who has it: "10 days late,
 * waiting on Logistics". It is read from the order's row in the list and from
 * nothing the panel loads afterwards, so only a refresh of the list changes it.
 *
 * The order of the rules is what a person has to know first: that an order is
 * void, a draft or done, that it is late, that a check found something, that
 * nobody has it, that stock is short, and only then where it simply waits. An order that is on its
 * way gets no praise: nothing here is measured against a promise, so "on time"
 * would be a guess.
 */
export function peekLead(
  row: OrderRow,
  t: TFunction,
  roleLabel: (role: NonNullable<OrderRow["ownerRole"]>) => string,
): PeekLead {
  const held = heldAtOf(row);
  const team = held.kind === "team" ? roleLabel(held.role) : null;
  const label = row.status?.label ?? row.workflowStatus;
  const shortage = row.shortage ? shortSentence(row, t) : null;
  const named = row.status !== null && NAMES_THE_PROBLEM.has(row.status.code);
  const exceptions =
    row.openExceptions > (named ? 1 : 0)
      ? t("peek.lead.exceptions", { count: row.openExceptions })
      : null;
  const say = (
    what: string,
    notes: (string | null)[] = [],
    late: string | null = null,
  ): PeekLead => ({
    sentence: team ? t("peek.lead.withTeam", { what, team }) : what,
    late,
    notes: notes.filter(
      (note): note is string => note !== null && note !== what,
    ),
  });

  if (row.captureState === "void") return say(t("peek.lead.void"));
  if (row.captureState === "draft") {
    return say(t("peek.lead.draft"), [shortage]);
  }
  if (row.step === ALL_DONE) {
    return say(label ?? t("cells.done"), [t("peek.lead.allDone"), exceptions]);
  }
  if (row.overdue?.overdue) {
    const late = t("peek.lead.late", { count: row.overdue.daysOverdue });
    return say(
      late,
      [row.overdue.reason ?? label, exceptions ?? shortage],
      late,
    );
  }
  if (row.openExceptions > 0) {
    return named && label
      ? say(label, [exceptions, shortage])
      : say(t("peek.lead.exceptions", { count: row.openExceptions }), [
          label,
          shortage,
        ]);
  }
  if (isTypedHere(row)) {
    return say(t("cells.notInFlow"), [t("peek.lead.noTask"), shortage]);
  }
  // Cancelled or closed: its label is the whole of it, and stock is not its problem.
  if (isInFlowHere(row) && team === null) {
    return say(label ?? t(stageWordKey(row)));
  }
  if (shortage) return say(t("peek.lead.short"), [label, shortage]);
  if (team) {
    return {
      sentence: t("peek.lead.team", { team }),
      late: null,
      notes: label ? [label] : [],
    };
  }
  return say(label ?? t(stageWordKey(row)));
}

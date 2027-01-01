import {
  roleSchema,
  type CheckException,
  type MaskedField,
  type Role,
  type UnmaskedCheckException,
} from "@orderpilot/shared";
import {
  SAMPLE_RULES,
  mask,
  maskAmount,
} from "../../governance/domain/masking.js";

/** The role to mask with. Anything that is not a known role is nobody. */
function roleOf(viewer: unknown): Role | null {
  const role = roleSchema.safeParse(viewer);
  return role.success ? role.data : null;
}

/**
 * The checks whose values carry no money: a count of units and a shipping
 * date. Every other check's values are taken as money, so a check this list
 * does not name, a new one included, is masked until it is added here.
 */
const CHECKS_WITHOUT_MONEY: ReadonlySet<string> = new Set([
  "mock.sample-quantity",
  "mock.sample-awb-due",
]);

const VALUES = ["expected", "actual", "difference"] as const;

/**
 * An exception as the person asking may see it (#291). A price check's
 * values go through area 4's amount rule, the one the Orders page, the tasks
 * and the tracker use, so a role that cannot see a price there cannot read
 * it here either. A quantity or a date goes through area 4's mask under a
 * field of its own, which no rule names today, so every role that reads the
 * queue sees it, and a rule added for it later applies here at once. Mask
 * with the role of the person asking, never the role that should fix it. A
 * missing or unknown role is nobody: it sees no price. The summary and the
 * tolerance stay as they are: the summary names no money figure, and the
 * tolerance is the check's setting, not an order's figure. It returns a new
 * object and leaves its input alone.
 */
export function toExceptionView(
  row: UnmaskedCheckException,
  viewer: unknown,
): CheckException {
  const role = roleOf(viewer);
  const money = !CHECKS_WITHOUT_MONEY.has(row.ruleId);
  const masked = (name: (typeof VALUES)[number]): MaskedField =>
    money
      ? maskAmount(role, row[name])
      : mask(SAMPLE_RULES, role, `exception.${name}`, row[name]);
  return {
    ...row,
    expected: masked("expected"),
    actual: masked("actual"),
    difference: masked("difference"),
  };
}

/**
 * The text the queue's quick search reads, in lower case: the order, the
 * customer, the check and the summary, and each value the person asking may
 * see. It reads a masked row, so a value hidden from them is not there to be
 * found: typing a hidden price finds nothing, and the count says nothing.
 */
export function searchTextOf(view: CheckException): string {
  const shown = VALUES.flatMap((name) => {
    const field = view[name];
    return field.masked || field.value === null ? [] : [field.value];
  });
  return [
    view.orderNo,
    view.customerNo,
    view.customerName,
    view.ruleLabel,
    view.summary,
    ...shown,
  ]
    .join(" ")
    .toLowerCase();
}

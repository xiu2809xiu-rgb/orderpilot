import type { ClassifiedDocumentType } from "@orderpilot/shared";
import type { KindAt } from "./kinds.js";
import type { NameAt } from "./names.js";
import type { NumberAt, OrderNamed } from "./numbers.js";
import { setOf, type Place, type Sentence } from "./words.js";

// One search for one thing, as the offline mock sorts what a sentence names.
// Every word of a search has to fit one paper, and no paper is from Quillon and
// from Barrow, so "the invoices from Quillon and Barrow" are two searches.

/** What is named together: a kind of paper, its numbers and its company. */
interface Group {
  readonly kinds: readonly KindAt[];
  readonly numbers: readonly NumberAt[];
  readonly names: readonly NameAt[];
}

const typedIn = ({ kinds }: Group): readonly KindAt[] =>
  kinds.filter(({ type }) => type !== null);

/** One thing to look for, with what the sentence says only once for several. */
export interface Wish {
  readonly type: ClassifiedDocumentType | null;
  readonly numbers: readonly NumberAt[];
  readonly name: NameAt | undefined;
  /** What was named with it and is not looked for. */
  readonly others: readonly Place[];
}

const JOINS = setOf("and or & plus also well");

/**
 * Whether another thing begins with `item`: after "and", with a number straight
 * behind a number, or after a comma when something of its sort was named already.
 */
function beginsAnother(
  { words }: Sentence,
  last: Place,
  item: Place,
  { isSecond, isNumber }: { isSecond: boolean; isNumber: boolean },
): boolean {
  const between = words.slice(last.next, item.at);
  if (between.some(({ low }) => JOINS.has(low))) return true;
  // "Invoices 88020 to 88025", and not "the POs from Quillon to Barrow"
  if (isNumber && isSecond && between.some(({ low }) => low === "to")) {
    return true;
  }
  const isListed = words.slice(last.next - 1, item.at).some(({ ends }) => ends);
  return isSecond && (isListed || between.length === 0);
}

function groupsOf(sentence: Sentence, all: Group): readonly Group[] {
  // "My documents, type: packing list" goes on with the same papers.
  const sorts: readonly (readonly Place[])[] = [
    typedIn(all),
    all.numbers,
    all.names,
  ];
  const items = [...all.kinds, ...all.numbers, ...all.names].sort(
    (one, two) => one.at - two.at,
  );
  const starts: number[] = [];
  for (const [index, item] of items.entries()) {
    const last = items[index - 1];
    const since = starts.at(-1) ?? 0;
    const isSecond = sorts.some(
      (sort) =>
        sort.some(({ at }) => at === item.at) &&
        sort.some(({ at }) => at >= since && at < item.at),
    );
    const isNumber = all.numbers.some(({ at }) => at === item.at);
    if (
      last === undefined ||
      beginsAnother(sentence, last, item, { isSecond, isNumber })
    ) {
      starts.push(item.at);
    }
  }
  return starts.map((from, index) => {
    const to = starts[index + 1] ?? Infinity;
    const isWithin = ({ at }: Place): boolean => at >= from && at < to;
    return {
      kinds: all.kinds.filter(isWithin),
      numbers: all.numbers.filter(isWithin),
      names: all.names.filter(isWithin),
    };
  });
}

/**
 * The kind that is looked for: the first, or the one that a number belongs to.
 * "Which PO is the invoice 88020 for?" names an invoice, and its row names the
 * PO. A PO number stands on every paper of that PO.
 */
const kindOf = (group: Group): KindAt | undefined =>
  typedIn(group).find(({ next }) =>
    group.numbers.some(({ at, order }) => at === next && order?.by !== "po"),
  ) ?? typedIn(group)[0];

/**
 * Whether a kind is said for both: "the packing list for PO 4500123 and PO
 * 7700412", "the invoices 88020 and 88021". In "the invoice 88020 and PK-5512"
 * it is only the first one's.
 */
function sharesKind(first: Group, second: Group): boolean {
  if (second.kinds.length > 0) return false;
  const [one, two] = [first.numbers[0], second.numbers[0]];
  if (two === undefined) return one === undefined;
  if (one?.order?.by === "po") return true;
  return two.order?.by !== "po" && first.kinds.some(({ many }) => many);
}

const isNamed = ({ numbers, names }: Group): boolean =>
  numbers.length + names.length > 0;
/** "The invoice from Quillon", and not "Quillon's invoice", which speaks of that one only. */
const isNamedBehind = ({ kinds, numbers, names }: Group): boolean => {
  const [kind] = kinds;
  return [...numbers, ...names].some(
    ({ at }) => kind === undefined || at > kind.at,
  );
};

/** "The invoice from Quillon for Barrow": no paper is from both, so the one whose place is surer is looked for. */
const nameOf = ({ names }: Group): NameAt | undefined =>
  names.toSorted((one, two) => one.rank - two.rank)[0];

/** The things that a sentence names, in its order. */
export function wishesIn(sentence: Sentence, all: Group): readonly Wish[] {
  const groups = groupsOf(sentence, all);
  const kindAt = (index: number): KindAt | undefined => {
    const group = groups[index];
    const [last, next] = [groups[index - 1], groups[index + 1]];
    if (group === undefined) return undefined;
    const own = kindOf(group);
    if (own !== undefined) return own;
    if (last !== undefined && sharesKind(last, group)) return kindAt(index - 1);
    // "Quillon and Barrow invoices"
    const [name] = next?.names ?? [];
    const kind = next && kindOf(next);
    const isSaidBehind =
      name !== undefined && kind !== undefined && name.at < kind.at;
    return isSaidBehind && group.kinds.length + group.numbers.length === 0
      ? kind
      : undefined;
  };
  return groups.map((group, index) => {
    const kind = kindAt(index);
    // "The PO and the invoice from Quillon", "PO 4500123 and its packing list"
    const named = isNamed(group)
      ? group
      : (groups.slice(index).find(isNamedBehind) ??
        groups.slice(0, index).findLast(isNamed) ??
        group);
    const name = nameOf(named);
    // Each row names the PO of its paper, so a PO beside another kind is not left out.
    const kinds = typedIn(group).filter(
      ({ type }) => type !== "CUSTOMER_PO" && type !== kind?.type,
    );
    return {
      type: kind?.type ?? null,
      numbers: named.numbers,
      name,
      others: [...kinds, ...named.names.filter((one) => one !== name)],
    };
  });
}

/** The order that is named, by its own number before any PO number. */
export const orderOf = (numbers: readonly NumberAt[]): OrderNamed | undefined =>
  (
    numbers.find(({ order }) => order?.by === "order") ??
    numbers.find(({ order }) => order !== null)
  )?.order ?? undefined;

import type { ClassifiedDocumentType } from "@orderpilot/shared";
import type { PrintedDays } from "./dates.js";
import type { KindAt } from "./kinds.js";
import type { NameAt } from "./names.js";
import type { NumberAt, OrderNamed } from "./numbers.js";
import type { StateAt } from "./states.js";
import type { DatedAt } from "./times.js";
import {
  DETERMINERS,
  joinBetween,
  JOINS,
  leaveOut,
  lowAt,
  setOf,
  type Place,
  type Sentence,
} from "./words.js";

// One search for one thing, as the offline mock sorts what a sentence names.
// Every word of a search has to fit one paper, and no paper is from Quillon and
// from Barrow, so "the invoices from Quillon and Barrow" are two searches.

/** What is named together: a kind of paper, its numbers and its company, and what is said of it. */
interface Group {
  readonly kinds: readonly KindAt[];
  readonly numbers: readonly NumberAt[];
  readonly names: readonly NameAt[];
  readonly states: readonly StateAt[];
  readonly dated: readonly DatedAt[];
}

const typedIn = ({ kinds }: Group): readonly KindAt[] =>
  kinds.filter(({ type }) => type !== null);

/** One thing to look for, with what the sentence says only once for several. */
export interface Wish {
  readonly type: ClassifiedDocumentType | null;
  readonly numbers: readonly NumberAt[];
  readonly name: NameAt | undefined;
  /** One search for each. */
  readonly states: readonly StateAt[];
  readonly days: PrintedDays | null;
  /** What is searched by may be no company, or stand on another paper only. */
  readonly guessed: boolean;
}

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
  const printed = all.dated.filter(({ days }) => days !== null);
  // "My documents, type: packing list" goes on with the same papers.
  const sorts: readonly (readonly Place[])[] = [
    typedIn(all),
    all.numbers,
    all.names,
    printed,
  ];
  const items = [...all.kinds, ...all.numbers, ...all.names, ...printed].sort(
    (one, two) => one.at - two.at,
  );
  const isDate = (item: Place): boolean =>
    printed.some(({ at }) => at === item.at);
  const starts: number[] = [];
  for (const [index, item] of items.entries()) {
    const last = items[index - 1];
    const since = starts.at(-1) ?? 0;
    const isSecondOf = (one: Place): boolean =>
      sorts.some(
        (sort) =>
          sort.some(({ at }) => at === one.at) &&
          sort.some(({ at }) => at >= since && at < item.at),
      );
    // "PO 4500123 and the November invoices": the month is that of the papers behind it.
    const next = items[index + 1];
    const isOfNext =
      isDate(item) && all.kinds.some(({ at }) => at === item.next);
    const isSecond = isSecondOf(item);
    const isByDate = isDate(item) && (isSecond || !isOfNext);
    const isNumber = all.numbers.some(({ at }) => at === item.at);
    // What stands before a paper is said of it: "and the unconfirmed invoices".
    // "And November" begins with its "and".
    const join = joinBetween(
      sentence,
      last?.next ?? 0,
      item.at + (isDate(item) ? 1 : 0),
    );
    // "POs from Quillon and from December" are one thing, and no date is one by itself.
    const begins = isByDate
      ? isSecond && join !== -1
      : !items.slice(0, index).every(isDate) &&
        last !== undefined &&
        beginsAnother(sentence, last, item, {
          isSecond: isOfNext && next ? isSecondOf(next) : isSecond,
          isNumber,
        });
    if (index === 0) starts.push(0);
    else if (begins) starts.push(join === -1 ? item.at : join);
  }
  return starts.map((from, index) => {
    const to = starts[index + 1] ?? Infinity;
    const isWithin = ({ at }: Place): boolean => at >= from && at < to;
    return {
      kinds: all.kinds.filter(isWithin),
      numbers: all.numbers.filter(isWithin),
      names: all.names.filter(isWithin),
      states: all.states.filter(isWithin),
      dated: all.dated.filter(isWithin),
    };
  });
}

/** "Invoice 88020": a number straight behind a kind is that of a paper of this kind, and a PO number stands on every paper of that PO. */
const numberOf = (kind: KindAt, { numbers }: Group): NumberAt | undefined =>
  numbers.find(({ at, order }) => at === kind.next && order?.by !== "po");

/**
 * The kind that is looked for: the first, or the one that a number belongs to.
 * "Which PO is the invoice 88020 for?" names an invoice, and its row names the PO.
 */
const kindOf = (group: Group): KindAt | undefined =>
  typedIn(group).find((kind) => numberOf(kind, group)) ?? typedIn(group)[0];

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
const areBehind = ({ kinds }: Group, places: readonly Place[]): boolean =>
  places.some(({ at }) => kinds[0] === undefined || at > kinds[0].at);

/** What tells a paper of the group from others of its kind, for each way to say it. */
const WAYS: readonly ((group: Group) => readonly string[])[] = [
  ({ states }) => states.map(({ state }) => state),
  ({ dated }) => dated.map(({ days }) => JSON.stringify(days)),
  ({ numbers, names }) => [...numbers, ...names].map(({ text }) => text),
];
const LATEST = setOf("last latest newest recent");
/** "My last packing list" is one that is meant by itself. */
const isLatest = ({ words }: Sentence, { kinds }: Group): boolean =>
  kinds.some(({ at, many }) => !many && LATEST.has(lowAt({ words }, at - 1)));
/**
 * "The confirmed invoices and the invoices from Quillon": each says in its own
 * way which invoices are meant, so neither takes anything from the other. In
 * "confirmed POs and unconfirmed POs from Quillon" both are of Quillon.
 */
function areToldApart(sentence: Sentence, one: Group, two: Group): boolean {
  const isOfAKind =
    one.kinds.length > 0 &&
    two.kinds.length > 0 &&
    kindOf(one)?.type === kindOf(two)?.type;
  const isTold = (group: Group): boolean =>
    isLatest(sentence, group) || WAYS.some((way) => way(group).length > 0);
  const differ = WAYS.some((way) => {
    const [first, second] = [way(one).join(), way(two).join()];
    return first !== "" && second !== "" && first !== second;
  });
  return isOfAKind && isTold(one) && isTold(two) && !differ;
}

const isOnOnePaper = (group: Group): boolean =>
  group.numbers.some(({ isFile }) => isFile) ||
  group.kinds.some((kind) => numberOf(kind, group)?.order === null);
/** "My last PO" is one that is meant by itself, and "its PO" belongs to another paper. */
const OF_ITS_OWN = setOf("my our last latest newest recent");

/** "The invoice from Quillon for Barrow": no paper is from both, so the one whose place is surer is looked for. */
const nameOf = ({ names }: Group): NameAt | undefined =>
  names.toSorted((one, two) => one.rank - two.rank)[0];

/**
 * The states or the dates that are said of one thing: its own, or those that
 * stand once for several, as in "confirmed POs and invoices" and "the POs and
 * the invoices from December". `named` has its number or its company.
 */
function saidOf<T extends Place>(
  sentence: Sentence,
  groups: readonly Group[],
  { index, named }: { index: number; named: Group },
  of: (group: Group) => readonly T[],
): readonly T[] {
  const group = groups[index];
  if (group === undefined) return [];
  if (of(group).length > 0) return of(group);
  const mayShare = (one: Group): boolean =>
    of(one).length > 0 && !areToldApart(sentence, group, one);
  const earlier = isLatest(sentence, group)
    ? undefined
    : groups.slice(0, index).findLast(mayShare);
  const later = groups.slice(index + 1).find(mayShare);
  const [kind] = group.kinds;
  if (kind === undefined) {
    if (earlier && sharesKind(earlier, group)) return of(earlier);
    // "Which of PO 4500123 and PO 4500124 need checking?", and not "PO 4500123 and the invoices from December"
    const isForBoth = group.numbers.length === 0 || later?.kinds.length === 0;
    return later && isForBoth ? of(later) : [];
  }
  // A number tells which paper is meant, and that of a part does not.
  const isOne =
    named.numbers.some(({ order }) => order !== null) ||
    named.kinds.some((one) => numberOf(one, named) !== undefined);
  if (isOne) return [];
  // "POs and invoices that need checking", and not "the POs and the unconfirmed ones from Barrow"
  const first = [
    ...(later?.kinds ?? []),
    ...(later?.numbers ?? []),
    ...(later?.names ?? []),
  ].map(({ at }) => at);
  const isLast = later && of(later).some(({ at }) => at > Math.min(...first));
  if (isLast) return of(later);
  if (earlier === undefined) return [];
  // "The confirmed POs and the invoices", "POs from Quillon in December and invoices from Barrow"
  const before = lowAt(sentence, kind.at - 1);
  const isApart =
    DETERMINERS.has(before) && !/^(?:its|their|his|her)$/.test(before);
  const saysMore =
    group.names.length + group.states.length + group.dated.length > 0;
  return isApart || (saysMore && areBehind(earlier, of(earlier)))
    ? []
    : of(earlier);
}

/** The things that a sentence names, in its order. What is named and not looked for is left over. */
export function wishesIn(sentence: Sentence, all: Group): readonly Wish[] {
  const groups = groupsOf(sentence, all);
  const kindAt = (index: number): KindAt | undefined => {
    const group = groups[index];
    const last = groups[index - 1];
    if (group === undefined) return undefined;
    const own = kindOf(group);
    if (own !== undefined) return own;
    if (last !== undefined && sharesKind(last, group)) return kindAt(index - 1);
    // "Quillon, Halvorn and Barrow invoices", "October or December POs"
    const isBare = ({ kinds, numbers }: Group): boolean =>
      kinds.length + numbers.length === 0;
    const next = groups.slice(index + 1).find((one) => !isBare(one));
    const kind = next && kindOf(next);
    const isSaidBehind = (of: (one: Group) => readonly Place[]): boolean =>
      of(group).length > 0 &&
      of(next ?? group).some(({ at }) => at < (kind?.at ?? 0));
    const isBehind =
      isSaidBehind(({ names }) => names) || isSaidBehind(({ dated }) => dated);
    return isBare(group) && isBehind ? kind : undefined;
  };
  return groups.flatMap((group, index) => {
    const kind = kindAt(index);
    // "The invoice of 18 December and PO 4500123": its own date tells which one is meant.
    const mayBeNamedBy = (one: Group): boolean =>
      isNamed(one) &&
      (group.dated.length === 0 || one.numbers.length === 0) &&
      !areToldApart(sentence, group, one);
    // "The PO and the invoice from Quillon", "PO 4500123 and its packing list"
    const beside = isNamed(group)
      ? group
      : (groups
          .slice(index)
          .find(
            (one) =>
              mayBeNamedBy(one) &&
              areBehind(one, [...one.numbers, ...one.names]),
          ) ??
        (isLatest(sentence, group)
          ? group
          : groups.slice(0, index).findLast(mayBeNamedBy)) ??
        group);
    // Each row names the PO of its paper, so a PO beside another kind is not left out.
    const others = typedIn(group).filter(({ type }) => type !== "CUSTOMER_PO");
    // "Invoice 88020 and its packing list": that number stands on no other paper.
    const isOfAnother =
      beside !== group && group.kinds.length > 0 && isOnOnePaper(beside);
    const isByItself =
      group.states.length + group.dated.length > 0 ||
      group.kinds.some(
        ({ at, many }) => many || OF_ITS_OWN.has(lowAt(sentence, at - 1)),
      );
    if (isOfAnother && !isByItself) {
      leaveOut(sentence, others);
      return [];
    }
    const named = isOfAnother ? group : beside;
    const name = nameOf(named);
    const printed = group.dated.filter(({ days }) => days !== null);
    leaveOut(sentence, [
      ...others.filter(({ type }) => type !== kind?.type),
      ...named.names.filter((one) => one !== name),
      ...printed.slice(1),
    ]);
    const at = { index, named };
    const dated = saidOf(sentence, groups, at, (one) => one.dated);
    return [
      {
        type: kind?.type ?? null,
        numbers: named.numbers,
        name,
        states: saidOf(sentence, groups, at, (one) => one.states),
        days: dated.find(({ days }) => days !== null)?.days ?? null,
        // "PK-5512 and its invoice": nothing says whether it is a part or that paper alone.
        guessed:
          name?.guessed === true ||
          (named !== group &&
            named.numbers.some(({ order }) => order === null)),
      },
    ];
  });
}

/** The order that is named, by its own number before any PO number. */
export const orderOf = (numbers: readonly NumberAt[]): OrderNamed | undefined =>
  (
    numbers.find(({ order }) => order?.by === "order") ??
    numbers.find(({ order }) => order !== null)
  )?.order ?? undefined;

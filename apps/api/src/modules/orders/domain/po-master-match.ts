import {
  closeNames,
  editDistance,
  nameSlips,
  type SeedMatch,
  type SeedMatchedOn,
  type SeedPossibleMatch,
} from "@orderpilot/shared";
import type {
  PoMatchCustomer,
  PoMatchItem,
} from "../../master-data/po-master-lists.js";

/** Most possible matches offered for one printed value. */
export const MAX_POSSIBLE_MATCHES = 5;

/**
 * Trimmed, lower case, inner runs of spaces made one. An identifier is
 * compared this way and never looser: "A-1" is not "A1".
 */
export function normaliseKey(raw: string | null | undefined): string {
  return (raw ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

/** Slips allowed for an identifier of this length: the rule of the names. */
function slipsAllowed(length: number): number {
  if (length <= 3) return 0;
  return length <= 7 ? 1 : 2;
}

function emptyMatch(
  printedNo: string | null,
  printedName: string | null,
): SeedMatch {
  return {
    printedNo,
    printedName,
    matchedNo: null,
    matchedName: null,
    matchedOn: null,
    possibleMatches: [],
  };
}

/**
 * Matches what a customer PO printed to Business Central records, on numbers
 * only. A name is never a key, not even an identical one: it can only be
 * offered, so a person decides (CLAUDE.md data rules). Nothing is ever picked
 * for the person from a possible match.
 *
 * It holds whole lists because the mock reader's are small (64 customers, 300
 * items). A real connector (P-20) must give this a search instead of the lists.
 */
export class PoMasterMatcher {
  constructor(
    private readonly customers: readonly PoMatchCustomer[],
    private readonly items: readonly PoMatchItem[],
  ) {}

  customer(printedNo: string | null, printedName: string | null): SeedMatch {
    const key = normaliseKey(printedNo);
    const hit =
      key === ""
        ? undefined
        : this.customers.find((c) => normaliseKey(c.no) === key);
    if (hit) {
      return {
        printedNo,
        printedName,
        matchedNo: hit.no,
        matchedName: hit.name,
        matchedOn: "customer_no",
        possibleMatches: [],
      };
    }
    const name = (printedName ?? "").trim();
    if (name === "") return emptyMatch(printedNo, printedName);
    const records = this.customers.map((c) => ({
      number: c.no,
      name: c.name,
    }));
    const wanted = normaliseKey(name);
    const close = closeNames(name, records, { limit: records.length });
    // An identical name leads, then the closest, as the form's own search does.
    const identical = close.filter((r) => normaliseKey(r.name) === wanted);
    const others = close.filter((r) => normaliseKey(r.name) !== wanted);
    const possibleMatches = [...identical, ...others]
      .slice(0, MAX_POSSIBLE_MATCHES)
      .map((r): SeedPossibleMatch => ({
        no: r.number,
        name: r.name,
        basis: "name",
      }));
    return { ...emptyMatch(printedNo, printedName), possibleMatches };
  }

  /** The item a PO line names by its part number: No., then part number, then vendor item No. */
  item(
    printedPartNumber: string | null,
    printedDescription: string | null,
  ): SeedMatch {
    const key = normaliseKey(printedPartNumber);
    const base = emptyMatch(printedPartNumber, printedDescription);
    if (key === "") return base;
    const levels: readonly {
      on: SeedMatchedOn;
      of: (item: PoMatchItem) => string;
    }[] = [
      { on: "item_no", of: (i) => i.no },
      { on: "part_number", of: (i) => i.partNumber },
      { on: "vendor_item_no", of: (i) => i.vendorItemNo },
    ];
    for (const level of levels) {
      const found = this.items.filter((i) => normaliseKey(level.of(i)) === key);
      const [only, ...rest] = found;
      if (only && rest.length === 0) {
        return {
          ...base,
          matchedNo: only.no,
          matchedName: only.description,
          matchedOn: level.on,
        };
      }
      if (only) {
        // Two items share the identifier: neither is right until a person says.
        return {
          ...base,
          possibleMatches: found
            .toSorted((a, b) => a.no.localeCompare(b.no, "en"))
            .slice(0, MAX_POSSIBLE_MATCHES)
            .map((i) => ({
              no: i.no,
              name: i.description,
              basis: "shared_identifier" as const,
            })),
        };
      }
    }
    return {
      ...base,
      possibleMatches: this.closeItems(key, printedDescription),
    };
  }

  /**
   * The customer whose Business Central No. is this number, and no other: not
   * a look-alike name, and never a part number (the order page, ADR 0105).
   */
  customerByNo(no: string | null): PoMatchCustomer | null {
    const key = normaliseKey(no);
    if (key === "") return null;
    return this.customers.find((c) => normaliseKey(c.no) === key) ?? null;
  }

  /** The item whose Business Central No. is this number: not its part number or vendor item No. */
  itemByNo(no: string | null): PoMatchItem | null {
    const key = normaliseKey(no);
    if (key === "") return null;
    return this.items.find((i) => normaliseKey(i.no) === key) ?? null;
  }

  /**
   * Customers with a similar name and another number. The matched number and
   * the number as written are never offered, so a possible match can never be
   * the match itself. The order page shows these beside a matched record too.
   */
  customerLookAlikes(
    matchedNo: string | null,
    printedNo: string | null,
    name: string | null,
  ): SeedPossibleMatch[] {
    const typed = (name ?? "").trim();
    if (typed === "") return [];
    const exclude = this.excluded(matchedNo, printedNo);
    const records = this.customers.map((c) => ({ number: c.no, name: c.name }));
    return closeNames(typed, records, {
      exclude,
      limit: MAX_POSSIBLE_MATCHES,
    }).map((r) => ({ no: r.number, name: r.name, basis: "name" as const }));
  }

  /**
   * Items with a similar description and another number. When the number matched
   * nothing, a number a few slips away is offered too (a typing slip).
   */
  itemLookAlikes(
    matchedNo: string | null,
    printedNo: string | null,
    description: string | null,
  ): SeedPossibleMatch[] {
    const exclude = this.excluded(matchedNo, printedNo);
    if (matchedNo === null) {
      return this.closeItems(normaliseKey(printedNo), description, exclude);
    }
    return this.closeItems("", description, exclude);
  }

  private excluded(
    matchedNo: string | null,
    printedNo: string | null,
  ): ReadonlySet<string> {
    const numbers = new Set<string>();
    for (const no of [matchedNo, printedNo]) {
      if (no === null) continue;
      numbers.add(no);
      const key = normaliseKey(no);
      for (const c of this.customers)
        if (normaliseKey(c.no) === key) numbers.add(c.no);
      for (const i of this.items)
        if (normaliseKey(i.no) === key) numbers.add(i.no);
    }
    return numbers;
  }

  private closeItems(
    key: string,
    printedDescription: string | null,
    exclude: ReadonlySet<string> = new Set(),
  ): SeedPossibleMatch[] {
    const allowed = key === "" ? -1 : slipsAllowed(key.length);
    const description = (printedDescription ?? "").trim();
    const found: { slips: number; match: SeedPossibleMatch }[] = [];
    for (const item of this.items) {
      if (exclude.has(item.no)) continue;
      const identifierSlips = [item.no, item.partNumber, item.vendorItemNo]
        .map(normaliseKey)
        .filter((candidate) => candidate !== "")
        .map((candidate) => editDistance(key, candidate))
        .filter((slips) => slips <= allowed);
      const best =
        identifierSlips.length > 0 ? Math.min(...identifierSlips) : null;
      if (best !== null) {
        found.push({
          slips: best,
          match: {
            no: item.no,
            name: item.description,
            basis: "identifier_slips",
          },
        });
        continue;
      }
      if (description === "") continue;
      const slips = nameSlips(description, item.description);
      if (slips !== null) {
        found.push({
          slips,
          match: { no: item.no, name: item.description, basis: "description" },
        });
      }
    }
    return found
      .sort(
        (a, b) =>
          a.slips - b.slips || a.match.no.localeCompare(b.match.no, "en"),
      )
      .slice(0, MAX_POSSIBLE_MATCHES)
      .map((entry) => entry.match);
  }
}

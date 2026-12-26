import {
  DOCUMENT_FIELD_KINDS,
  DOCUMENT_FIELD_SETS,
  PO_DOCUMENT_FIELD_KINDS,
  PO_DOCUMENT_REQUIRED_KEYS,
  type DocumentFieldKey,
  type DocumentValueKind,
  type ReadableDocumentType,
} from "@orderpilot/shared";

// What the scorer needs to know about one kind of document (ADR 0093, and the
// typed figures of #632). The PO's profile is the default and is built from
// exactly the constants the scorer always used, so a PO is scored as it was.
// A PI, an invoice and a packing list differ in five things the scorer must not
// take from the PO: the keys they hold, the keys they require, the keys that
// must match exactly, what a line needs, and whether a line needs the currency.

/**
 * Part number, quantity, unit price and currency: the four values that must
 * match exactly across every document (capability D). The headline gate also
 * demands 100% of them. A type's own list is these, cut to the keys it holds.
 */
export const MATCH_CRITICAL_KEYS = [
  "lines.partNumber",
  "lines.quantity",
  "lines.unitPrice",
  "currency",
] as const satisfies readonly DocumentFieldKey[];

/**
 * Why a key the truth files hold is not scored.
 * - never-a-field: a bank detail is never a field of the app (CLAUDE.md
 *   section 5), so a value given for it is an invented one and stays so.
 * - not-read-yet: the app has no field for it yet, so a value given for it is
 *   listed as read but not scored, and is neither missed nor invented.
 */
export type NotReadReason = "never-a-field" | "not-read-yet";

export interface FieldProfile {
  readonly type: ReadableDocumentType;
  readonly kinds: Readonly<Record<string, DocumentValueKind>>;
  readonly required: ReadonlySet<string>;
  readonly critical: ReadonlySet<string>;
  /** The keys a line needs to be right. */
  readonly lineNeeds: readonly string[];
  /** Whether a line is right only when the header's currency is right too. */
  readonly currencyMustMatch: boolean;
  /** The keys of the truth files that are set aside, each with its reason. Never a key of `kinds`. */
  readonly notRead: ReadonlyMap<string, NotReadReason>;
}

const PO_LINE_NEEDS = ["lines.partNumber", "lines.quantity", "lines.unitPrice"];

export const PO_PROFILE: FieldProfile = {
  type: "CUSTOMER_PO",
  kinds: PO_DOCUMENT_FIELD_KINDS,
  required: new Set<string>(PO_DOCUMENT_REQUIRED_KEYS),
  critical: new Set<string>(MATCH_CRITICAL_KEYS),
  lineNeeds: PO_LINE_NEEDS,
  currencyMustMatch: true,
  notRead: new Map(),
};

// Source of the names: build-fields.ts of packages/synthetic-documents, which
// writes them into the truth files. Per type, never one list for all.
const NOT_READ: Readonly<
  Record<ReadableDocumentType, ReadonlyMap<string, NotReadReason>>
> = {
  CUSTOMER_PO: new Map(),
  PROFORMA_INVOICE: new Map<string, NotReadReason>([
    ["bankBeneficiary", "never-a-field"],
    ["bankName", "never-a-field"],
    ["bankAccountNo", "never-a-field"],
    ["swiftCode", "never-a-field"],
  ]),
  SALES_INVOICE: new Map(),
  PACKING_LIST: new Map<string, NotReadReason>([
    ["lines.cartons", "not-read-yet"],
    ["lines.grossWeight", "not-read-yet"],
    ["totalCartons", "not-read-yet"],
    ["totalGrossWeight", "not-read-yet"],
  ]),
};

/** The profile of a type: its own keys from the app's field set, never the whole union. */
export function profileOf(type: ReadableDocumentType): FieldProfile {
  if (type === "CUSTOMER_PO") return PO_PROFILE;
  const set = DOCUMENT_FIELD_SETS[type];
  const keys = new Set<string>(set.keys);
  return {
    type,
    kinds: Object.fromEntries(
      set.keys.map((key) => [key, DOCUMENT_FIELD_KINDS[key]]),
    ),
    required: new Set<string>(set.requiredKeys),
    critical: new Set<string>(MATCH_CRITICAL_KEYS.filter((k) => keys.has(k))),
    lineNeeds: set.neededLineKeys,
    currencyMustMatch: keys.has("currency"),
    notRead: NOT_READ[type],
  };
}

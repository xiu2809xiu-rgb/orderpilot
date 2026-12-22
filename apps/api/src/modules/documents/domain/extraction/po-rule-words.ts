import type { DocumentFieldKey } from "@orderpilot/shared";

// The written-out words of the Mock AI's rule reader. Every entry is here
// because purchase orders from many companies use it, never because one demo
// file does. The tables are arrays and never walked by key: a new field has to
// be named in the places that read it.

/** Every field outside the item lines, of any type: a vocabulary names the ones it labels. */
export type LabelTarget = Exclude<DocumentFieldKey, `lines.${string}`>;

/** A label of a field. `loose` ones are common words, so a value found by one is only "probable". */
export interface LabelRow {
  readonly target: LabelTarget;
  readonly labels: readonly string[];
  readonly loose: readonly string[];
}

export const LABEL_ROWS: readonly LabelRow[] = [
  {
    target: "customerName",
    labels: [
      "customer",
      "customer name",
      "company name",
      "company",
      "purchaser",
    ],
    loose: ["company"],
  },
  {
    target: "customerNumber",
    labels: [
      "customer number",
      "customer no",
      "customer code",
      "customer id",
      "customer account",
      "cust no",
      "cust code",
      "account number",
      "account no",
      "account code",
    ],
    loose: [],
  },
  {
    target: "poNumber",
    labels: [
      "po number",
      "po no",
      "po #",
      "p o number",
      "p o no",
      "po ref",
      "po reference",
      "our po number",
      "purchase order number",
      "purchase order no",
      "purchase order #",
      "purchase order ref",
      "order number",
      "order no",
      "order #",
      "order ref",
      "order reference",
    ],
    loose: ["order number", "order no", "order #", "order ref"],
  },
  {
    target: "poDate",
    labels: [
      "po date",
      "p o date",
      "order date",
      "date of order",
      "date ordered",
      "date issued",
      "issue date",
      "purchase order date",
      "po issue date",
    ],
    loose: [],
  },
  {
    target: "requiredDate",
    labels: [
      "required by",
      "required date",
      "date required",
      "required delivery date",
      "delivery date",
      "delivery by",
      "deliver by",
      "need by",
      "needed by",
      "date needed",
      "due date",
      "expected delivery",
      "expected delivery date",
      "requested delivery date",
      "ship by",
    ],
    loose: ["due date", "ship by"],
  },
  {
    target: "currency",
    labels: ["currency", "currency code", "curr", "ccy"],
    loose: [],
  },
  {
    target: "incoterms",
    labels: [
      "incoterms",
      "incoterm",
      "inco terms",
      "delivery terms",
      "shipping terms",
      "terms of delivery",
      "trade terms",
    ],
    loose: ["shipping terms"],
  },
  {
    target: "paymentTerms",
    labels: [
      "payment terms",
      "payment term",
      "terms of payment",
      "payment conditions",
      "credit terms",
    ],
    loose: [],
  },
  {
    target: "billTo",
    labels: [
      "bill to",
      "billed to",
      "billing address",
      "bill address",
      "invoice to",
      "invoice address",
      "invoicing address",
      "sold to",
    ],
    loose: ["sold to"],
  },
  {
    target: "shipTo",
    labels: [
      "ship to",
      "shipped to",
      "ship to address",
      "deliver to",
      "delivery to",
      "delivery address",
      "shipping address",
      "consignee",
    ],
    loose: ["consignee"],
  },
  {
    target: "buyerContact",
    labels: [
      "buyer",
      "buyer name",
      "buyer contact",
      "contact",
      "contact person",
      "ordered by",
      "placed by",
      "issued by",
      "requested by",
      "prepared by",
      "purchasing contact",
      "attention",
      "attn",
    ],
    loose: ["contact", "attention", "attn", "prepared by"],
  },
  {
    target: "subtotal",
    labels: [
      "subtotal",
      "sub total",
      "total before tax",
      "total before gst",
      "total before vat",
      "total excl tax",
      "total excluding tax",
      "total exc tax",
      "total ex tax",
      "goods total",
      "merchandise total",
      "items total",
    ],
    loose: [],
  },
  {
    target: "tax",
    labels: [
      "tax",
      "taxes",
      "vat",
      "gst",
      "igst",
      "sales tax",
      "service tax",
      "tax amount",
      "vat amount",
      "gst amount",
      "total tax",
    ],
    loose: [],
  },
  {
    target: "freight",
    labels: [
      "freight",
      "freight charges",
      "freight charge",
      "freight cost",
      "shipping",
      "shipping charges",
      "shipping charge",
      "shipping cost",
      "shipping and handling",
      "shipping handling",
      "delivery charges",
      "delivery charge",
      "delivery cost",
      "handling",
      "carriage",
      "transport charges",
    ],
    loose: ["handling", "carriage"],
  },
  {
    target: "total",
    labels: [
      "total",
      "grand total",
      "total amount",
      "total due",
      "amount due",
      "total payable",
      "amount payable",
      "total amount payable",
      "order total",
      "po total",
      "total value",
      "total price",
      "total cost",
      "total order value",
      "total order amount",
      "total incl tax",
      "total including tax",
      "total inc tax",
      "total incl gst",
      "total including gst",
      "total with tax",
      "net payable",
      "balance due",
    ],
    loose: ["total value", "total price", "total cost"],
  },
];

/** Words that label something that is not a field of the PO: what stands next to them is never a value. */
export const CAPTIONS: readonly string[] = [
  "vendor",
  "vendor name",
  "vendor address",
  "supplier",
  "supplier name",
  "supplier address",
  "seller",
  "remarks",
  "remark",
  "notes",
  "note",
  "comments",
  "comment",
  "instructions",
  "special instructions",
  "ship from",
  "signature",
  "authorised signature",
  "authorized signature",
  "authorised by",
  "authorized by",
  "signed",
  "stamp",
  "company stamp",
  "terms and conditions",
  "terms of purchase",
  "conditions of purchase",
  "general terms",
  "ship via",
  "shipping method",
  "mode of transport",
  "payment method",
  "tax id",
  "tax number",
  "gst number",
  "gst no",
  "vat number",
  "vat no",
  "uen",
  "registration number",
  "telephone",
  "tel",
  "phone",
  "fax",
  "email",
  "e mail",
  "website",
  "page",
];

/** Captions that open the supplier's own block: its name and address are never the customer's. */
export const SUPPLIER_CAPTIONS: readonly string[] = [
  "vendor",
  "vendor name",
  "vendor address",
  "supplier",
  "supplier name",
  "supplier address",
  "seller",
  "ship from",
];

/** The bare labels of a PO number: they count only with a number in their own piece. */
export const BARE_NUMBER_LABELS: readonly string[] = [
  "no",
  "number",
  "num",
  "nr",
  "#",
];
/**
 * The words that close a letter, in lower case. The name under one is the
 * letter's signatory: a PO written as a letter prints its buyer there, with
 * no label.
 */
export const LETTER_CLOSINGS: readonly string[] = [
  "yours faithfully",
  "yours sincerely",
  "yours truly",
  "sincerely",
  "best regards",
  "kind regards",
  "regards",
];

/** The bare label of a PO date. */
export const BARE_DATE_LABELS: readonly string[] = ["date", "dated", "issued"];
/** A bare "date" next to one of these is a signature's date, not the PO's. */
export const SIGNATURE_WORDS: readonly string[] = [
  "signature",
  "authorised",
  "authorized",
  "stamp",
  "signed",
];

/** A column heading of the item table and what it holds. */
export type ColumnKind =
  | "part"
  | "description"
  | "quantity"
  | "unitPrice"
  | "amount"
  | "counter"
  | "unit"
  | "other";

export interface HeadingWord {
  readonly kind: ColumnKind;
  readonly words: readonly string[];
  /** A common word ("price", "total", "item"): the column is read, but only as "probable". */
  readonly loose: boolean;
}

const heading = (
  kind: ColumnKind,
  phrases: readonly string[],
  loose: readonly string[] = [],
): readonly HeadingWord[] =>
  phrases.map((phrase) => ({
    kind,
    words: phrase.split(" "),
    loose: loose.includes(phrase),
  }));

/** Longest phrase first, so "unit price" is never read as "unit" and "price". */
export const HEADING_WORDS: readonly HeadingWord[] = [
  ...heading("part", [
    "part number",
    "part no",
    "part #",
    "part code",
    "part",
    "item code",
    "product code",
    "product number",
    "product no",
    "material number",
    "material no",
    "material",
    "article number",
    "article no",
    "article",
    "catalog number",
    "catalogue number",
    "cat no",
    "sku",
    "mpn",
    "model number",
    "model no",
    "model",
    "mfr part",
    "manufacturer part",
  ]),
  ...heading(
    "description",
    [
      "item description",
      "product description",
      "description of goods",
      "goods description",
      "description",
      "item name",
      "product name",
      "particulars",
      "details",
      "goods",
      "product",
    ],
    ["details", "goods", "product"],
  ),
  ...heading(
    "quantity",
    [
      "quantity ordered",
      "ordered quantity",
      "order quantity",
      "qty ordered",
      "ordered qty",
      "order qty",
      "quantity",
      "qty",
      "ordered",
    ],
    ["ordered"],
  ),
  ...heading(
    "unitPrice",
    [
      "unit price",
      "price per unit",
      "price each",
      "unit cost",
      "unit rate",
      "net price",
      "price",
      "rate",
    ],
    ["price", "rate", "net price"],
  ),
  ...heading(
    "amount",
    [
      "line amount",
      "line total",
      "line value",
      "extended price",
      "extended amount",
      "ext price",
      "ext amount",
      "net amount",
      "net value",
      "total amount",
      "total price",
      "amount",
      "total",
      "value",
      "extended",
    ],
    ["total", "value", "extended", "net value", "net amount"],
  ),
  ...heading("unit", ["unit of measure", "uom", "u/m", "um"]),
  ...heading("counter", [
    "line number",
    "line no",
    "item number",
    "item no",
    "serial no",
    "sl no",
    "sr no",
    "srl no",
    "s no",
    "sno",
    "s n",
    "item",
    "line",
    "ln",
    "sl",
    "sr",
    "sn",
    "no",
    "pos",
    "position",
    "#",
  ]),
].sort((a, b) => b.words.length - a.words.length);

/**
 * The words of a unit of measure, in lower case. A description that ends in
 * one, in a table with a unit column that has no piece of its own, has run
 * into that column: the word is the unit, not part of the description.
 */
export const UNIT_WORDS: readonly string[] = [
  "pcs",
  "pc",
  "ea",
  "each",
  "set",
  "sets",
  "unit",
  "units",
  "nos",
  "box",
  "pack",
  "pkt",
  "ctn",
  "roll",
  "lot",
  "kit",
  "pair",
];

/** Heading kinds that make a row the heading of the item table: three of these, and it is. */
export const TABLE_OWN_KINDS: readonly ColumnKind[] = [
  "part",
  "description",
  "quantity",
  "unitPrice",
  "amount",
];

/** The codes the reader knows, in lower case. The same ones as the value reader's, for the same customers. */
export const CURRENCY_CODES: readonly string[] = [
  "usd",
  "sgd",
  "eur",
  "gbp",
  "inr",
  "lkr",
  "bdt",
  "pkr",
  "npr",
  "mvr",
  "aed",
  "vnd",
  "idr",
  "myr",
  "thb",
  "php",
  "cny",
  "jpy",
  "hkd",
  "aud",
];

/** The ending of a company's name, in lower case without punctuation. */
export const COMPANY_ENDINGS: readonly string[] = [
  "ltd",
  "limited",
  "pvt",
  "pte",
  "private",
  "inc",
  "incorporated",
  "llc",
  "llp",
  "lp",
  "corp",
  "corporation",
  "co",
  "company",
  "gmbh",
  "ag",
  "bv",
  "nv",
  "sa",
  "sas",
  "srl",
  "spa",
  "plc",
  "bhd",
  "fze",
  "fzco",
  "fzc",
  "pjsc",
  "jsc",
  "ltda",
  "group",
  "holdings",
];

/** What a document calls itself, so that its title is never taken for a company. */
export const TITLE_PHRASES: readonly string[] = [
  "purchase order",
  "order confirmation",
  "order form",
  "po listing",
  "proforma invoice",
  "pro forma invoice",
  "tax invoice",
  "commercial invoice",
  "invoice",
  "packing list",
  "packing slip",
  "quotation",
  "delivery note",
];

/** Titles of other documents: a page that starts like one is probably not a customer's PO. */
export const OTHER_TITLES: readonly string[] = [
  "proforma invoice",
  "pro forma invoice",
  "tax invoice",
  "commercial invoice",
  "invoice",
  "packing list",
  "packing slip",
];

export const INCOTERM_CODES: readonly string[] = [
  "exw",
  "fca",
  "fas",
  "fob",
  "cfr",
  "cif",
  "cpt",
  "cip",
  "dap",
  "dpu",
  "dat",
  "ddp",
];

/** A value that points somewhere else is not the value. */
export const POINTER_STARTS: readonly string[] = [
  "see",
  "please see",
  "as per",
  "per",
  "refer",
  "please refer",
  "according to",
  "as above",
  "as below",
  "as attached",
  "as stated",
];
export const POINTER_WORDS: readonly string[] = [
  "overleaf",
  "attached",
  "annexed",
];

/** Words that may start the rest of a label's own piece without being part of the value. */
export const FILLER_STARTS: readonly string[] = ["is", "are"];

export const MAX_REST_WORDS = 8;

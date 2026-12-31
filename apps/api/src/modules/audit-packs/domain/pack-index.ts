import { setImmediate as nextTurn } from "node:timers/promises";
import type { AuditPackLeftOut, DocumentType } from "@orderpilot/shared";
import { writeTextPdf } from "@orderpilot/synthetic-documents";
import { IndexSheet, type Cell, type Column } from "./index-sheet.js";
import type { PackEvent } from "./pack-history.js";
import { LOOSE_FOLDER, paperWords } from "./pack-names.js";
import type { PackCheck, PackOrder, PackPaper } from "./pack-types.js";
import {
  LEFT_OUT_WORDS,
  amountInWords,
  dayInWords,
  momentInWords,
} from "./pack-words.js";

/** A paper of the plan, and what became of it. */
export interface PlacedPaper {
  readonly paper: PackPaper;
  /** Its file's name inside its folder. */
  readonly fileName: string | null;
  /** Why it has no file. Null for one that has, and for one that is only expected. */
  readonly leftOut: AuditPackLeftOut | null;
}

export interface IndexedOrder {
  readonly order: PackOrder;
  readonly papers: readonly PlacedPaper[];
  readonly history: readonly PackEvent[];
  /** Finance has confirmed a payment, which proves it as an advice of the bank does. */
  readonly paid: boolean;
  /** Its workflow says so, whether or not the invoice itself is on record. */
  readonly invoiced: boolean;
}

/** What an auditor asks for with an invoice. Any one kind of an entry meets it. */
export type WantedPapers = readonly (readonly DocumentType[])[];

export interface PackIndexFacts {
  readonly title: string;
  readonly orders: readonly IndexedOrder[];
  /** The papers that hang on none of these orders. */
  readonly loose: readonly PlacedPaper[];
  /** "Mei Tan, Support". */
  readonly madeBy: string;
  readonly madeAt: Date;
  readonly wanted: WantedPapers;
  /** Every page says so while the data is made up. */
  readonly synthetic: boolean;
}

const LEFT_OUT_COLUMNS: readonly Column[] = [
  { label: "Without a file", at: 0, width: 116 },
  { label: "Papers", at: 124, width: 36 },
  { label: "Why", at: 168, width: 339 },
];
const ORDER_COLUMNS: readonly Column[] = [
  { label: "Order", at: 0, width: 92 },
  { label: "Customer", at: 98, width: 150 },
  { label: "PO", at: 254, width: 84 },
  { label: "Ordered", at: 344, width: 58 },
  { label: "Total", at: 408, width: 72 },
  { label: "Files", at: 486, width: 21 },
];
const PAPER_COLUMNS: readonly Column[] = [
  { label: "Paper", at: 0, width: 84 },
  { label: "Number", at: 90, width: 92 },
  { label: "Came in", at: 188, width: 78 },
  { label: "Checked by", at: 272, width: 86 },
  { label: "File", at: 364, width: 143 },
];
const HISTORY_COLUMNS: readonly Column[] = [
  { label: "When", at: 0, width: 92 },
  { label: "What happened", at: 98, width: 290 },
  { label: "By", at: 394, width: 113 },
];

/** A heading, the lines under it, and enough of its table to say what it is. */
const START_OF_A_BLOCK = 96;

const counted = (count: number, one: string, many: string) =>
  `${String(count)} ${count === 1 ? one : many}`;

/**
 * The index of an audit pack: what each paper is, when it came in and who
 * checked it, and where its file is or why there is none. It is one PDF, so an
 * auditor reads it, searches it and prints it without this app.
 */
export async function drawIndex(facts: PackIndexFacts): Promise<Uint8Array> {
  const sheet = new IndexSheet();
  drawFront(sheet, facts);
  for (const order of facts.orders) {
    drawOrder(sheet, order, facts.wanted);
    // Hundreds of orders take a second or more, and the server has others to answer.
    await nextTurn();
  }
  if (facts.loose.length > 0) {
    sheet.gap(18);
    sheet.begin(LOOSE_FOLDER, START_OF_A_BLOCK);
    sheet.text(LOOSE_FOLDER, "heading");
    sheet.text("These belong to no order of this pack.", "quiet", 6);
    drawPapers(sheet, facts.loose, { loose: true });
    sheet.close();
  }
  const title = `Audit pack: ${facts.title}`;
  return writeTextPdf(
    sheet.finish(facts.synthetic ? `Synthetic demo data. ${title}` : title),
    {
      title,
      subject: `Index of an audit pack, made by ${facts.madeBy}`,
      keywords: facts.synthetic ? ["Synthetic demo data"] : [],
      author: "OrderPilot",
      madeAt: facts.madeAt,
    },
  );
}

function drawFront(sheet: IndexSheet, facts: PackIndexFacts): void {
  const placed = [
    ...facts.orders.flatMap(({ papers }) => papers),
    ...facts.loose,
  ];
  const files = placed.filter(({ fileName }) => fileName !== null).length;
  sheet.text("Audit pack", "title", 2);
  sheet.text(facts.title, "heading", 4);
  sheet.text(
    `Made by ${facts.madeBy}, on ${momentInWords(facts.madeAt)} Singapore time.`,
    "quiet",
    10,
  );
  const orders = facts.orders.length;
  sheet.text(
    `${orders > 0 ? `${counted(orders, "order", "orders")}, ` : ""}${counted(files, "file", "files")}.`,
    "strong",
    2,
  );

  const reasons = new Map<AuditPackLeftOut, number>();
  for (const { leftOut } of placed) {
    if (leftOut !== null) reasons.set(leftOut, (reasons.get(leftOut) ?? 0) + 1);
  }
  if (reasons.size > 0) {
    sheet.gap(10);
    sheet.head(LEFT_OUT_COLUMNS);
    for (const [why, count] of reasons) {
      const { row, says } = LEFT_OUT_WORDS[why];
      sheet.row(LEFT_OUT_COLUMNS, [row, String(count), says]);
    }
  }

  // With one order, the order itself follows at once.
  if (orders < 2) return;
  sheet.gap(18);
  sheet.text("Orders", "heading", 4);
  sheet.head(ORDER_COLUMNS);
  for (const { order, papers } of facts.orders) {
    sheet.row(ORDER_COLUMNS, [
      order.orderNo,
      customerOf(order),
      order.poNo,
      dayInWords(order.orderDate),
      amountInWords(order.currencyCode, order.total),
      String(papers.filter(({ fileName }) => fileName !== null).length),
    ]);
  }
}

function drawOrder(
  sheet: IndexSheet,
  indexed: IndexedOrder,
  wanted: WantedPapers,
): void {
  const { order, papers, history } = indexed;
  sheet.gap(18);
  sheet.begin(order.orderNo, START_OF_A_BLOCK);
  sheet.pair(
    `${order.orderNo}  ${customerOf(order)}`,
    order.status ?? "No team has it yet",
    "heading",
    "quiet",
  );
  sheet.text(
    `PO ${order.poNo}, ordered ${dayInWords(order.orderDate)}, ${amountInWords(order.currencyCode, order.total)}`,
    "quiet",
    6,
  );
  drawPapers(sheet, papers);
  const missing = missingPapers(indexed, wanted);
  if (missing.length > 0) {
    sheet.gap(4);
    sheet.text(`Nothing here for: ${missing.join(", ")}.`, "quiet", 2);
  }
  if (history.length > 0) {
    sheet.gap(8);
    sheet.head(HISTORY_COLUMNS);
    for (const { at, what, by } of history) {
      sheet.row(HISTORY_COLUMNS, [momentInWords(at), what, by]);
    }
  }
  sheet.close();
}

function drawPapers(
  sheet: IndexSheet,
  papers: readonly PlacedPaper[],
  { loose = false } = {},
): void {
  if (papers.length === 0) {
    sheet.text("No paper of this order has come in.", "quiet", 2);
    return;
  }
  sheet.head(PAPER_COLUMNS);
  for (const { paper, fileName, leftOut } of papers) {
    sheet.row(
      PAPER_COLUMNS,
      [
        paperWords(paper.type),
        paper.number ?? "",
        paper.cameIn === null
          ? `Due ${paper.due === null ? "later" : dayInWords(paper.due)}`
          : dayInWords(paper.cameIn),
        checkOf(paper),
        [
          fileName ??
            (leftOut === null ? "Not here yet" : LEFT_OUT_WORDS[leftOut].row),
          // A vendor's paper can hang on a sales order, and any paper on a draft.
          loose && paper.orderNo !== null
            ? `Filed with order ${paper.orderNo}`
            : "",
        ],
      ],
      fileName === null ? "quiet" : "body",
    );
  }
}

/** The kinds of paper that an auditor asks for with an invoice, and that an invoiced order has not. */
export function missingPapers(
  { papers, paid, invoiced }: Omit<IndexedOrder, "order" | "history">,
  wanted: WantedPapers,
): readonly string[] {
  const here = new Set(
    papers.flatMap(({ paper: { type, cameIn } }) =>
      type !== null && cameIn !== null ? [type] : [],
    ),
  );
  // Before its invoice an order is under way, and what it lacks is not missing.
  if (!invoiced && !here.has("SALES_INVOICE")) return [];
  if (paid) here.add("PAYMENT_ADVICE");
  return wanted
    .filter((kinds) => !kinds.some((kind) => here.has(kind)))
    .map((kinds) =>
      kinds.map((kind) => lowerFirst(paperWords(kind))).join(" or "),
    );
}

/** "customer PO", but "SPR form": an abbreviation keeps its capitals. */
function lowerFirst(words: string): string {
  return /^[A-Z][a-z]/.test(words)
    ? words.charAt(0).toLowerCase() + words.slice(1)
    : words;
}

function customerOf({ customerName, customerNo }: PackOrder): string {
  return `${customerName} (${customerNo})`;
}

function checkOf({ cameIn, checked, type }: PackPaper): Cell {
  if (cameIn === null) return "";
  // Nothing is said of a paper whose kind may not be said either.
  if (checked === null) return type === null ? "" : "Nobody yet";
  return checkInWords(checked);
}

function checkInWords({ by, at, typeOnly }: PackCheck): Cell {
  return [
    typeOnly ? `Kind only: ${by}` : by,
    at === null ? "" : dayInWords(at),
  ];
}

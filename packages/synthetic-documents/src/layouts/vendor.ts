import { PAGE, type Canvas, type Color } from "../canvas.js";
import type { DocumentFacts } from "../facts.js";
import type { Fields } from "../fields.js";
import type { FieldSpec } from "../model.js";
import { drawTable, type Column, type TableLook } from "../table.js";
import { MUTED, RULE, assertFits, type DrawLayout } from "./kit.js";

const BRICK: Color = [0.55, 0.22, 0.12];
const INK: Color = [0.1, 0.1, 0.12];
const LEFT = 48;
const RIGHT_EDGE = PAGE.width - LEFT;
const ROW = 14;

const COLUMNS: Column[] = [
  { id: "no", label: "No.", width: 28 },
  { id: "partNumber", label: "Part number", width: 104 },
  { id: "description", label: "Description", width: 170 },
  { id: "quantity", label: "Quantity", width: 54, align: "right" },
  { id: "unitPrice", label: "Unit price", width: 66, align: "right" },
  {
    id: "amount",
    label: "Amount",
    width: RIGHT_EDGE - LEFT - 422,
    align: "right",
  },
];

const LOOK: TableLook = {
  font: "serif",
  bold: "serifBold",
  size: 9.8,
  headColor: BRICK,
  rule: [0.62, 0.45, 0.38],
  rowRule: true,
  padX: 4,
  padY: 5,
};

/** Labels in one column and their values in the next, a row each. */
function pairs(
  canvas: Canvas,
  rows: readonly (readonly [label: string, field: FieldSpec | null])[],
  [labelAt, valueAt]: readonly [number, number],
  top: number,
  look: { align: "left" | "right"; mono?: boolean },
): void {
  rows.forEach(([label, field], i) => {
    if (!field) return;
    const y = top + i * ROW;
    canvas.text(label, labelAt, y, { font: "serif", size: 9.5, color: MUTED });
    canvas.put(field, valueAt, y, {
      font: look.mono === true ? "mono" : "serifBold",
      size: look.mono === true ? 9 : 10,
      align: look.align,
    });
  });
}

/**
 * Where the vendor wants to be paid. As on Spectra's own PI, the page says in
 * plain words that the account is not real.
 */
function paymentDetails(
  canvas: Canvas,
  facts: DocumentFacts,
  bank: NonNullable<Fields["bank"]>,
  top: number,
): void {
  canvas.text("Payment details", LEFT, top, {
    font: "serifBold",
    size: 12,
    color: BRICK,
  });
  canvas.text(
    "Demo bank details for this synthetic document. Not a real account: do not pay.",
    LEFT,
    top + ROW,
    { font: "serif", size: 9, color: MUTED },
  );
  const columns = [LEFT, LEFT + 84] as const;
  pairs(
    canvas,
    [
      ["Beneficiary", bank.beneficiary],
      ["Bank", bank.bankName],
    ],
    columns,
    top + 34,
    { align: "left" },
  );
  pairs(
    canvas,
    [
      ["Account No", bank.accountNo],
      ["SWIFT", bank.swiftCode],
      ["IBAN", bank.iban],
    ],
    columns,
    top + 34 + 2 * ROW,
    { align: "left", mono: true },
  );
  canvas.text(
    `Please quote ${facts.number} with your payment.`,
    LEFT,
    top + 44 + 5 * ROW,
    { font: "serif", size: 9.5 },
  );
}

/** A vendor's proforma invoice to Spectra: its letterhead, a serif type, and its bank details as a list. */
export const drawVendor: DrawLayout = (canvas, facts, f) => {
  canvas.text(facts.seller.name, LEFT, 64, {
    font: "serifBold",
    size: 21,
    color: BRICK,
  });
  canvas.text(facts.seller.address.join(", "), LEFT, 80, {
    font: "serif",
    size: 9.5,
    color: MUTED,
  });
  canvas.line([LEFT, 92], [RIGHT_EDGE, 92], BRICK, 1.4);
  canvas.text("Proforma invoice", LEFT, 122, {
    font: "serifBold",
    size: 15,
    color: INK,
  });

  const top = 150;
  const shipAt = LEFT + 172;
  const label = { font: "serif", size: 9.5, color: MUTED } as const;
  canvas.text("Bill to", LEFT, top, label);
  canvas.put(f.customerName, LEFT, top + ROW, { font: "serifBold", size: 10 });
  if (f.billTo) {
    canvas.putLines(f.billTo, LEFT, top + 2 * ROW, ROW, {
      font: "serif",
      size: 10,
    });
  }
  canvas.text("Ship to", shipAt, top, label);
  canvas.putLines(f.shipTo, shipAt, top + ROW, ROW, {
    font: "serif",
    size: 10,
  });
  pairs(
    canvas,
    [
      ["PI No.", f.number],
      ["PI date", f.issueDate],
      ["Valid until", f.otherDate],
      ["Your PO No.", f.poRef],
      ["Currency", f.currency],
    ],
    [LEFT + 340, RIGHT_EDGE],
    top,
    { align: "right" },
  );
  pairs(
    canvas,
    [
      ["Delivery terms", f.incoterms],
      ["Payment terms", f.paymentTerms],
    ],
    [LEFT, LEFT + 84],
    top + 90,
    { align: "left" },
  );

  const bottom = drawTable(canvas, LEFT, top + 122, COLUMNS, f.lines, LOOK);
  const due = facts.due ? `Due now (${facts.due.percent}%)` : "Due now";
  pairs(
    canvas,
    [
      ["Total (USD)", f.total],
      [due, f.amountDue],
      ["Balance before shipment", f.balanceDue],
    ],
    [RIGHT_EDGE - 190, RIGHT_EDGE - LOOK.padX],
    bottom + 20,
    { align: "right" },
  );
  if (f.bank) paymentDetails(canvas, facts, f.bank, bottom + 90);

  const sign = bottom + 260;
  assertFits(sign + ROW, "The vendor's PI");
  canvas.text(`For ${facts.seller.name}`, LEFT, sign - 40, {
    font: "serif",
    size: 10,
  });
  canvas.line([LEFT, sign], [LEFT + 170, sign], RULE, 0.7);
  canvas.text("Authorised signature", LEFT, sign + ROW, label);
};

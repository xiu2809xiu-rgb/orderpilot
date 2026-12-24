import type { LineValue } from "@/components/lines-grid";
import type { OrdersSeed200Data } from "@/lib/api/generated/model";
import type { OrderFormInput } from "./orderFormSchema";

export type OrderSeed = OrdersSeed200Data;

/** A PO line's row name in the form, so the panel finds the row its button writes to. */
export function seededLineId(documentId: string, lineIndex: number): string {
  return `po-${documentId}-${String(lineIndex)}`;
}

/**
 * The form's starting values from a seed. A customer is chosen only when the PO
 * printed a Business Central number that exists: a possible match is offered
 * on the panel and never put in the field. Each line keeps a name that stays
 * the same from one visit to the next, so a restored draft matches its rows.
 * The prepayment keeps the new order's default, as the server does not seed it.
 */
export function seededDefaults(seed: OrderSeed, today: string): OrderFormInput {
  return {
    version: null,
    customer:
      seed.customer.matchedNo === null
        ? null
        : {
            number: seed.customer.matchedNo,
            name: seed.customer.matchedName ?? "",
          },
    externalDocumentNo: seed.externalDocumentNo ?? "",
    orderDate: seed.orderDate ?? today,
    shipmentDate: seed.shipmentDate ?? "",
    prepaymentPercent: "100.00",
    currency: "USD",
    lines: seed.lines.map<LineValue>((line) => ({
      lineId: seededLineId(seed.document.id, line.lineIndex),
      item:
        line.item.matchedNo === null
          ? null
          : { number: line.item.matchedNo, name: line.item.matchedName ?? "" },
      description: "",
      quantity: line.quantity ?? "",
      unitPrice: line.unitPrice ?? "",
      unit: "",
      availableStock: null,
    })),
  };
}

/** Where the document is reviewed: the Upload screen opened on it. */
export function documentPath(documentId: string): string {
  return `/upload?document=${encodeURIComponent(documentId)}`;
}

/** The key a seeded form keeps its unsaved changes under: one per document. */
export function seededDraftKey(documentId: string): string {
  return `order.new.document.${documentId}`;
}

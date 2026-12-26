import { createHash } from "node:crypto";
import { canonicalJson } from "./canonical-json.js";
import type { WriteCommand } from "./write-command.js";

/** Bumped when the canonical form changes, so an old approval can never match a new hash. */
export const HASH_VERSION = 1;

/**
 * The hash a person's approval is bound to: the connector and the whole
 * command, in a canonical form. Leaving the connector out would let an
 * approval for one system be spent on another.
 */
export function previewHashOf(
  connectorId: string,
  command: WriteCommand,
): string {
  return createHash("sha256")
    .update(canonicalJson({ v: HASH_VERSION, connectorId, command }))
    .digest("hex");
}

export interface WritePreview {
  readonly target: string;
  readonly operation: string;
  readonly rows: readonly { readonly label: string; readonly value: string }[];
  readonly effects: readonly string[];
}

interface Row {
  label: string;
  value: string;
}

const row = (label: string, value: string | undefined): Row[] =>
  value === undefined || value === "" ? [] : [{ label, value }];

const lineRow = (
  line: {
    readonly itemNo: string;
    readonly quantity: string;
    readonly unitCost?: string | undefined;
  },
  at: number,
): Row => ({
  label: `Line ${String(at + 1)}`,
  value: `${line.itemNo} x ${line.quantity}${
    line.unitCost === undefined ? "" : ` at ${line.unitCost}`
  }`,
});

function rowsOf(command: WriteCommand): Row[] {
  switch (command.operation) {
    case "customer.create":
      return [
        ...row("Name", command.displayName),
        ...row("Address line 1", command.addressLine1),
        ...row("Address line 2", command.addressLine2),
        ...row("City", command.city),
        ...row("State", command.state),
        ...row("Country", command.country),
        ...row("Postal code", command.postalCode),
        ...row("Tax registration number", command.taxRegistrationNumber),
        ...row("Payment terms", command.paymentTermsCode),
        ...row("Currency", command.currencyCode),
      ];
    case "purchase-order.create":
      return [
        ...row("Vendor", command.vendorNo),
        ...row("Order date", command.orderDate),
        ...row("Expected receipt", command.expectedReceiptDate),
        ...command.lines.map(lineRow),
      ];
    case "purchase-order.receive":
      return [
        ...row("Order", command.purchaseOrderNo),
        ...row("Vendor", command.expected.vendorNo),
        ...command.expected.lines.map(lineRow),
      ];
  }
}

function effectsOf(command: WriteCommand): string[] {
  switch (command.operation) {
    case "customer.create":
      return ["Creates a customer card"];
    case "purchase-order.create": {
      const count = command.lines.length;
      return [
        `Creates a purchase order with ${String(count)} ${count === 1 ? "line" : "lines"}`,
      ];
    }
    case "purchase-order.receive":
      return [
        "Receives and invoices the order: stock goes up and the vendor's balance goes up",
        "Refuses to post if the order no longer matches the vendor and lines above",
      ];
  }
}

/**
 * What the approver reads. It is a pure function of the connector and the
 * command, as the hash is, so the same hash always means the same preview.
 */
export function renderPreview(
  connector: { readonly id: string; readonly label: string },
  command: WriteCommand,
): WritePreview {
  return {
    target: connector.label,
    operation: command.operation,
    rows: rowsOf(command),
    effects: effectsOf(command),
  };
}

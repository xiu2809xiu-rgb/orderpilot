import type { ClassifiedDocumentType, Role } from "@orderpilot/shared";
import { SAMPLE_RULES, mask } from "../../governance/domain/masking.js";

/**
 * Where each kind of paper can show a vendor's account while nobody has said
 * whose it is. A new kind does not compile until somebody decides its word.
 */
const CAN_SHOW_ONE: Readonly<
  Record<ClassifiedDocumentType, "anywhere" | "on no order" | "nowhere">
> = {
  CUSTOMER_PO: "nowhere",
  PROFORMA_INVOICE: "anywhere",
  // One on a sales order is our own to the customer. A loose one can be anybody's.
  SALES_INVOICE: "on no order",
  PACKING_LIST: "nowhere",
  AWB: "nowhere",
  BILL_OF_LADING: "nowhere",
  // Whatever somebody could give no better name, and a vendor's letter is such a paper.
  OTHER: "anywhere",
};

export interface PaperFacts {
  /** Whose paper it is, once a person decided it (ADR 0113). */
  readonly issuer: "OWN" | "VENDOR" | null;
  /** What it is, once a person settled it. What a model or a rule took it for is not enough here. */
  readonly settledType: ClassifiedDocumentType | null;
  readonly orderNo: string | null;
}

/**
 * Whether a page can show a vendor's bank account. What a person decided comes
 * first, and a paper of which nobody has said what it is may be a vendor's.
 */
export function mayShowVendorAccount({
  issuer,
  settledType,
  orderNo,
}: PaperFacts): boolean {
  if (issuer !== null) return issuer === "VENDOR";
  if (settledType === null) return true;
  const where = CAN_SHOW_ONE[settledType];
  return where === "anywhere" || (where === "on no order" && orderNo === null);
}

/** Area 4's rule for the account number in the vendor's record: a page that prints it follows the same one. */
export function canSeeVendorAccount(role: Role): boolean {
  return !mask(SAMPLE_RULES, role, "vendor.bankAccountNo", "0").masked;
}

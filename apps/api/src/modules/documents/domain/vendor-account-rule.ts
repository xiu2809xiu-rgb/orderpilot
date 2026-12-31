import type { ClassifiedDocumentType, Role } from "@orderpilot/shared";
import { SAMPLE_RULES, mask } from "../../governance/domain/masking.js";

/** The kinds of paper that can ask for a payment. A new kind does not compile until somebody decides its word. */
const CAN_PRINT_AN_ACCOUNT: Readonly<Record<ClassifiedDocumentType, boolean>> =
  {
    CUSTOMER_PO: false,
    PROFORMA_INVOICE: true,
    SALES_INVOICE: true,
    PACKING_LIST: false,
    AWB: false,
    BILL_OF_LADING: false,
    OTHER: true,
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
 * first. While nobody has said what a paper is, or whose proforma invoice it
 * is, it may be a vendor's. An invoice that hangs on a sales order is our own.
 * A loose one can be anybody's, so it counts as a vendor's too.
 */
export function mayShowVendorAccount({
  issuer,
  settledType,
  orderNo,
}: PaperFacts): boolean {
  if (issuer !== null) return issuer === "VENDOR";
  if (settledType === null || settledType === "PROFORMA_INVOICE") return true;
  return orderNo === null && CAN_PRINT_AN_ACCOUNT[settledType];
}

/** Area 4's rule for the account number in the vendor's record: a page that prints it follows the same one. */
export function canSeeVendorAccount(role: Role): boolean {
  return !mask(SAMPLE_RULES, role, "vendor.bankAccountNo", "0").masked;
}

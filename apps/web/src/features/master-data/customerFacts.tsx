import type { TFunction } from "i18next";
import type { CustomerDetail } from "@orderpilot/shared";
import { paymentTermsLabel } from "./paymentTerms";
import { countryName, type KeyFact } from "./pieces";

/**
 * What few people need about a customer. The address and the tax registration
 * number are Business Central's own fields; here both are made up and fake.
 */
export function customerFacts(
  customer: CustomerDetail,
  t: TFunction,
): KeyFact[] {
  const address = [
    customer.addressLine1,
    customer.addressLine2,
    customer.city,
    customer.state,
    customer.postalCode,
    countryName(customer.countryRegionCode),
  ]
    .filter((part) => part !== "")
    .join(", ");
  return [
    {
      id: "address",
      label: t("customer.details.address"),
      value: address,
      wrap: true,
    },
    {
      id: "tax",
      label: t("customer.details.taxRegistration"),
      value: (
        <span className="font-mono">{customer.taxRegistrationNumber}</span>
      ),
    },
    {
      id: "terms",
      label: t("customer.details.paymentTerms"),
      value: paymentTermsLabel(t, customer.paymentTermsCode),
    },
    {
      id: "currency",
      label: t("customer.details.currency"),
      value: customer.currencyCode,
    },
  ];
}

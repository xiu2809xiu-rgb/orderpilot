import { ValidationFailedError } from "../../../common/domain-error.js";
import type { ReservedAddressRefusal } from "../../mail/domain/reserved-address.js";

/** What a person is told when an address is refused. Written once: the edit and the send answer alike. */
const RECIPIENT_WORDS: Readonly<Record<ReservedAddressRefusal, string>> = {
  empty: "Enter a recipient.",
  "too-long": "The address is too long.",
  form: "Enter one plain address, such as name@customers.example.test.",
  domain:
    "Only addresses on a reserved test domain are accepted, such as example.com or customers.example.test. No customer receives anything.",
};

/** The 400 for a refused address, with a `recipient` detail. */
export function recipientRefusedError(
  refusal: ReservedAddressRefusal,
): ValidationFailedError {
  return new ValidationFailedError([
    { path: "recipient", message: RECIPIENT_WORDS[refusal] },
  ]);
}

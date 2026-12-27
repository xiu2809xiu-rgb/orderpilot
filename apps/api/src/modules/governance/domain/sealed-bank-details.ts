import { z } from "zod";
import type { SealedBankDetails } from "./bank-details.js";

const sealedField = z
  .object({ fingerprint: z.string(), masked: z.string() })
  .nullable();

/**
 * Sealed bank details as a JSON column holds them: a keyed fingerprint and a
 * last-four mask for each field, never a number. Every table that keeps them
 * writes and reads them through this one.
 */
export const sealedBankDetailsSchema: z.ZodType<SealedBankDetails> = z.object({
  bankAccountNo: sealedField,
  swiftCode: sealedField,
  iban: sealedField,
});

import { z } from "zod";
import { apiPath } from "./auth-routes.js";
import type { ClassifiedDocumentType } from "./document-classification.js";
import type { DocumentFieldKey } from "./document-fields.js";
import { dataEnvelope } from "./envelope.js";
import { maskedFieldSchema } from "./governance/masking.js";

// Who a proforma invoice asks to be paid, and into which account (#633, ADR
// 0113). Our own PI asks a customer to pay Spectra. A vendor's PI asks Spectra
// to pay the vendor, so its bank details are compared with what area 4 has
// stored for that vendor (ADR 0050). A full account number travels one way
// only, from the person who types it to the server: what comes back is the last
// four characters at most, and only for a role area 4 lets see them.

/**
 * The types a person is asked about. An invoice of ours prints no payment box,
 * so no rule could tell whose it is, and each one would cost a needless answer.
 */
export const DOCUMENT_TYPES_WITH_PAYEE: readonly ClassifiedDocumentType[] = [
  "PROFORMA_INVOICE",
];

/** Whether a document of this decided type asks somebody to be paid. */
export function asksToBePaid(type: ClassifiedDocumentType | null): boolean {
  return type !== null && DOCUMENT_TYPES_WITH_PAYEE.includes(type);
}

/**
 * The fields that name the customer a PI is made out to. A decision about one
 * of them can make our own paper a vendor's, so the question is asked again.
 */
export const MADE_OUT_TO_FIELDS: readonly DocumentFieldKey[] = [
  "customerName",
  "billTo",
];

/** Whose paper it is: Spectra's own, or a vendor's. */
export const PAYEE_ISSUERS = ["OWN", "VENDOR"] as const;
export const payeeIssuerSchema = z.enum(PAYEE_ISSUERS);
export type PayeeIssuer = z.infer<typeof payeeIssuerSchema>;

/** The details that decide where the money goes: the fields of Business Central's Vendor Bank Account. */
export const BANK_DETAIL_KEYS = ["bankAccountNo", "swiftCode", "iban"] as const;
export const bankDetailKeySchema = z.enum(BANK_DETAIL_KEYS);
export type BankDetailKey = z.infer<typeof bankDetailKeySchema>;

// ---- A typed detail -----------------------------------------------------------------

/** Why a typed detail is refused. The web words each one itself. */
export const BANK_DETAIL_CODES = ["blank", "bad_format"] as const;
export type BankDetailCode = (typeof BANK_DETAIL_CODES)[number];

/** Spaces, dots, hyphens and case never tell two details apart (ADR 0050, decision 4). */
const SEPARATORS = /[\s.-]/g;
const SHAPES: Readonly<Record<BankDetailKey, RegExp>> = {
  bankAccountNo: /^[A-Z0-9/]{4,34}$/,
  swiftCode: /^[A-Z]{6}[A-Z0-9]{2}(?:[A-Z0-9]{3})?$/,
  // No check digits: the demo's own accounts are made up, and would fail them.
  iban: /^[A-Z]{2}[0-9]{2}[A-Z0-9]{8,30}$/,
};
const FEWEST_DIGITS = 4;

/**
 * What is wrong with a detail as a person typed it, or null. The page's form
 * and the server both ask this, and neither repeats the value in its answer.
 */
export function bankDetailCodeOf(
  key: BankDetailKey,
  typed: string,
): BankDetailCode | null {
  const plain = typed.replace(SEPARATORS, "").toUpperCase();
  if (plain === "") return "blank";
  if (!SHAPES[key].test(plain)) return "bad_format";
  const digits = plain.replace(/[^0-9]/g, "").length;
  return key === "bankAccountNo" && digits < FEWEST_DIGITS
    ? "bad_format"
    : null;
}

// ---- What a decision sends -----------------------------------------------------------

/** Longer than any detail in any spelling: a longer one is the generic 400, never an echo. */
const TYPED_MAX = 100;

/** How a person gives one detail: as the page prints it, typed, or not on the paper. */
export const PAYEE_DETAIL_WAYS = ["READ", "TYPED", "NONE"] as const;
export const payeeDetailWaySchema = z.enum(PAYEE_DETAIL_WAYS);
export type PayeeDetailWay = z.infer<typeof payeeDetailWaySchema>;

export const givenBankDetailSchema = z.discriminatedUnion("how", [
  z.object({ how: z.literal("READ") }),
  z.object({ how: z.literal("TYPED"), value: z.string().max(TYPED_MAX) }),
  z.object({ how: z.literal("NONE") }),
]);
export type GivenBankDetail = z.infer<typeof givenBankDetailSchema>;

const documentVersion = z.int().min(1).max(2_147_483_647);

/** `PUT /documents/:id/payee`. It names the version of the document the person saw. */
export const documentPayeeDecisionBodySchema = z.discriminatedUnion("issuer", [
  z.object({ issuer: z.literal("OWN"), documentVersion }),
  z.object({
    issuer: z.literal("VENDOR"),
    documentVersion,
    /** Business Central's number. A vendor is never matched by name. */
    vendorNo: z.string().trim().min(1).max(20),
    details: z.object({
      bankAccountNo: givenBankDetailSchema,
      swiftCode: givenBankDetailSchema,
      iban: givenBankDetailSchema,
    }),
  }),
]);
export type DocumentPayeeDecisionBody = z.infer<
  typeof documentPayeeDecisionBodySchema
>;

// ---- What the route answers ------------------------------------------------------------

/**
 * What the page prints for a detail:
 *
 * - `read`: one value, in text a person can see, so it can be taken as printed;
 * - `several`: two or more different ones, or one that could be read in more
 *   than one way, so a person types the one to pay into;
 * - `picture`: a model read it from a picture, which is a claim about the paper,
 *   and nobody could compare it while it is masked, so a person types it;
 * - `unclear`: something is printed that may be one, and the rules cannot tell,
 *   so a person types it or says that there is none;
 * - `none`: nothing the rules know.
 */
export const PAYEE_DETAIL_FINDS = [
  "read",
  "several",
  "picture",
  "unclear",
  "none",
] as const;
export const payeeDetailFindSchema = z.enum(PAYEE_DETAIL_FINDS);
export type PayeeDetailFind = z.infer<typeof payeeDetailFindSchema>;

export const payeeDetailSchema = z.object({
  key: bankDetailKeySchema,
  found: payeeDetailFindSchema,
  /** Where it is printed, so that a person looks at the page itself. Null when nothing was found. */
  page: z.int().min(1).nullable(),
  /** [x, y, width, height] as fractions of the page, from its top left corner. */
  box: z.tuple([z.number(), z.number(), z.number(), z.number()]).nullable(),
  segmentIds: z.array(z.string()),
  /** How it was given. Null until somebody has decided. */
  given: payeeDetailWaySchema.nullable(),
  /** The last four characters of what was given, or else of what was read, by area 4's rule. Null when there is none. */
  value: maskedFieldSchema.nullable(),
});
export type PayeeDetail = z.infer<typeof payeeDetailSchema>;

/** How a vendor's details compare with what is stored for that vendor. */
export const PAYEE_CHECK_OUTCOMES = ["match", "no-details", "differs"] as const;
export const payeeCheckSchema = z.object({
  outcome: z.enum(PAYEE_CHECK_OUTCOMES),
  differingFields: z.array(bankDetailKeySchema),
});
export type PayeeCheck = z.infer<typeof payeeCheckSchema>;

export const documentPayeeSchema = z.object({
  documentId: z.uuid(),
  documentVersion: z.int().min(1),
  /**
   * What the paper itself says: a vendor's when it is made out to Spectra, our
   * own when it asks for Spectra to be paid. Null when the rules cannot tell.
   */
  suggested: payeeIssuerSchema.nullable(),
  /** The payee's name as printed, to read beside the vendor that is picked. Never matched on. */
  printedName: z.string().nullable(),
  details: z.array(payeeDetailSchema),
  decision: z
    .object({
      issuer: payeeIssuerSchema,
      vendorNo: z.string().nullable(),
      vendorName: z.string().nullable(),
      decidedAt: z.iso.datetime(),
      decidedById: z.uuid(),
    })
    .nullable(),
  /** Confirm the document waits for this decision. */
  left: z.boolean(),
  /** What the decided vendor's details say beside the stored ones. Null for our own paper and before a decision. */
  check: payeeCheckSchema.nullable(),
  /** The holds open on that vendor's payments now, whichever paper opened them. */
  openHolds: z.int().min(0),
});
export type DocumentPayee = z.infer<typeof documentPayeeSchema>;
export const documentPayeeResponseSchema = dataEnvelope(documentPayeeSchema);

export function documentPayeePath(documentId: string): string {
  return apiPath(`/documents/${documentId}/payee`);
}

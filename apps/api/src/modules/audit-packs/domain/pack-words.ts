import {
  SINGAPORE_OFFSET_MS,
  addDecimal,
  type AuditPackLeftOut,
  type MaskedField,
} from "@orderpilot/shared";

const DAY = new Intl.DateTimeFormat("en-SG", {
  dateStyle: "medium",
  timeZone: "UTC",
});

/** "17 Dec 2026", as the app writes a day. From a day such as 2026-12-17, or from a moment, whose day in Singapore it is. */
export function dayInWords(day: string | Date): string {
  return DAY.format(
    typeof day === "string"
      ? new Date(`${day}T00:00:00Z`)
      : new Date(day.getTime() + SINGAPORE_OFFSET_MS),
  );
}

/** "17 Dec 2026, 16:05", in Singapore. */
export function momentInWords(moment: Date): string {
  const time = new Date(moment.getTime() + SINGAPORE_OFFSET_MS)
    .toISOString()
    .slice(11, 16);
  return `${dayInWords(moment)}, ${time}`;
}

/** "December 2026", from 2026-12. */
export function monthInWords(month: string): string {
  return new Intl.DateTimeFormat("en-SG", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${month}-01T00:00:00Z`));
}

/** "USD 12,340.00", or that it is hidden. */
export function amountInWords(currency: string, amount: MaskedField): string {
  if (amount.masked || amount.value === null) return "Amount hidden";
  // Adding nothing gives every figure its cents.
  const [whole = "", cents = ""] = addDecimal(amount.value, "0").split(".");
  return `${currency} ${whole.replace(/\B(?=(\d{3})+$)/g, ",")}.${cents}`;
}

/** Why a paper has no file in the pack: a few words for its row, and a sentence for the first page. */
export const LEFT_OUT_WORDS: Readonly<
  Record<AuditPackLeftOut, { readonly row: string; readonly says: string }>
> = {
  NO_FILE: {
    row: "No file kept",
    says: "The paper is on record, and OrderPilot keeps no file of it.",
  },
  OTHER_SIGN_IN: {
    row: "In another sign-in",
    says: "Somebody stored it in a demo sign-in of their own, so its file stays there.",
  },
  PRICES: {
    row: "Shows prices",
    says: "It shows prices, which the role of whoever made this pack does not see.",
  },
  BANK_DETAILS: {
    row: "May show bank details",
    says: "It may show a vendor's bank account, which the role of whoever made this pack does not see.",
  },
  NOT_READ: {
    row: "Not readable yet",
    says: "Its file is still being read, or may not be shown.",
  },
  DAMAGED: {
    row: "File missing or changed",
    says: "The stored file is gone, or is no longer the one that came in.",
  },
};

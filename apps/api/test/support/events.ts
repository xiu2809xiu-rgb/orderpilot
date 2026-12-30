import type { DocumentConfirmedData, EventData } from "@orderpilot/shared";
import { Clock } from "../../src/common/clock.js";

// Events for the tests of the outbox and its delivery. Synthetic data only.

export const EVENT_NOW = new Date("2026-12-27T02:00:00.000Z");
export const DOCUMENT_ID = "0198f2c8-0000-7000-8000-000000000001";
export const PERSON_ID = "0198f2c8-0000-7000-8000-0000000000aa";

/** A clock a test moves by hand. */
export class MovableClock extends Clock {
  constructor(private at: Date = EVENT_NOW) {
    super();
  }

  now(): Date {
    return new Date(this.at);
  }

  forward(ms: number): void {
    this.at = new Date(this.at.getTime() + ms);
  }
}

/** A door a test opens when it wants whoever waits behind it to go on. */
export function door() {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, opened };
}

/** Whether a promise is still waiting after a moment in which it could have ended. */
export async function stillWaits(work: Promise<unknown>): Promise<boolean> {
  const waiting = Symbol("waiting");
  const moment = new Promise<symbol>((resolve) => {
    setTimeout(() => {
      resolve(waiting);
    }, 400);
  });
  return (await Promise.race([work, moment])) === waiting;
}

export function reopenedData(
  change: Partial<EventData<"document.reopened">> = {},
): EventData<"document.reopened"> {
  return {
    documentId: DOCUMENT_ID,
    documentType: "CUSTOMER_PO",
    documentVersion: 4,
    orderNo: null,
    reopenedAt: EVENT_NOW.toISOString(),
    reopenedById: PERSON_ID,
    ...change,
  };
}

/** A customer PO with one line, as the confirm stores it: the item is not known yet. */
export function confirmedData(
  change: Partial<DocumentConfirmedData> = {},
): DocumentConfirmedData {
  return {
    documentId: DOCUMENT_ID,
    documentType: "CUSTOMER_PO",
    documentVersion: 4,
    confirmedAt: EVENT_NOW.toISOString(),
    confirmedById: PERSON_ID,
    orderNo: null,
    vendorNo: null,
    currency: "USD",
    lines: [
      {
        lineIndex: 0,
        partNumber: "KB-1001",
        itemNo: null,
        matchStatus: "UNMATCHED",
        quantity: "12",
        unitPrice: "0.3350",
        amount: "4.02",
      },
    ],
    fields: [],
    ...change,
  };
}

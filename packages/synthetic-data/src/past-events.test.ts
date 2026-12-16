import { describe, expect, it } from "vitest";
import { createSyntheticDataset } from "./dataset.js";
import { addDays, dateInSingapore } from "./dates.js";

/** 00:00 on `reference` in Singapore, the one moment the generator may rely on having passed. */
function startOfDayInSingapore(reference: string): number {
  return Date.parse(`${addDays(reference, -1)}T16:00:00.000Z`);
}

interface Event {
  what: string;
  at: string;
}

/** Everything the dataset says has happened, by kind, with its moment. */
function pastEvents(reference: string): Event[] {
  const data = createSyntheticDataset({ referenceDate: reference });
  const events: Event[] = [];
  const add = (what: string, at: string | null | undefined) => {
    if (at) events.push({ what, at });
  };
  for (const row of data.exceptions) {
    add(`exception ${row.recordNo} opened`, row.openedAt);
    add(`exception ${row.recordNo} resolved`, row.resolvedAt);
  }
  for (const order of data.orders) {
    for (const doc of order.documents) {
      add(`${doc.type} of ${order.header.no} received`, doc.receivedAt);
    }
  }
  for (const pay of data.payments) {
    add(`payment of ${pay.orderNo} confirmed`, pay.confirmedAt);
  }
  for (const spr of data.sprs) {
    add(`${spr.recordNo} requested`, spr.requestedAt);
    add(`${spr.recordNo} decided`, spr.decision?.at);
  }
  for (const task of data.tasks)
    add(`task of ${task.orderNo ?? "none"} created`, task.createdAt);
  for (const reminder of data.reminders) {
    // A scheduled reminder is still to come; a sent or escalated one is not.
    if (reminder.stage !== "scheduled") {
      add(`reminder of ${reminder.orderNo} sent`, reminder.remindAt);
    }
  }
  return events;
}

// A Monday, a Sunday, a month end and the year end: the reference date moves
// every order's journey with it, so each one puts different rows on "today".
const REFERENCE_DATES = [
  "2026-11-02",
  "2026-12-06",
  "2026-12-10",
  "2026-12-31",
];

describe("every past event of the dataset", () => {
  it.each(REFERENCE_DATES)(
    "is no later than the start of %s in Singapore",
    (reference) => {
      const start = startOfDayInSingapore(reference);
      const events = pastEvents(reference);
      expect(events.length).toBeGreaterThan(300);
      const later = events.filter((event) => Date.parse(event.at) > start);
      expect(later).toEqual([]);
    },
  );

  it.each(REFERENCE_DATES)(
    "never puts a decision before its request or a resolution before its opening, on %s",
    (reference) => {
      const data = createSyntheticDataset({ referenceDate: reference });
      // At or after, not after: both moments of one order may land on the
      // start of the reference date and be equal.
      for (const spr of data.sprs) {
        if (!spr.decision) continue;
        expect(Date.parse(spr.decision.at)).toBeGreaterThanOrEqual(
          Date.parse(spr.requestedAt),
        );
      }
      for (const row of data.exceptions) {
        if (!row.resolvedAt) continue;
        expect(Date.parse(row.resolvedAt)).toBeGreaterThanOrEqual(
          Date.parse(row.openedAt),
        );
      }
    },
  );

  it.each(REFERENCE_DATES)(
    "dates a purchase order on the Singapore day its SPR was decided, on %s",
    (reference) => {
      const data = createSyntheticDataset({ referenceDate: reference });
      const pairs = data.purchaseOrders.flatMap((po) => {
        const spr = data.sprs.find((one) => one.navisionNo === po.no);
        return spr?.decision ? [{ po, decidedAt: spr.decision.at }] : [];
      });
      expect(pairs.length).toBeGreaterThan(0);
      for (const { po, decidedAt } of pairs) {
        expect(po.orderDate, po.no).toBe(dateInSingapore(decidedAt));
      }
    },
  );

  it("has an SPR decided on the reference date, so the line above is tried on it", () => {
    const reference = "2026-12-10";
    const start = new Date(startOfDayInSingapore(reference)).toISOString();
    const data = createSyntheticDataset({ referenceDate: reference });
    const raisedToday = data.sprs.filter(
      (spr) =>
        spr.decision?.at === start &&
        data.purchaseOrders.some((po) => po.no === spr.navisionNo),
    );
    expect(raisedToday.length).toBeGreaterThan(0);
  });

  it("still has an exception opened on the reference date itself", () => {
    // Guards the test above: it holds because the clock is respected, not
    // because no row was made for the day.
    const reference = "2026-12-10";
    const start = new Date(startOfDayInSingapore(reference)).toISOString();
    const data = createSyntheticDataset({ referenceDate: reference });
    expect(data.exceptions.some((row) => row.openedAt === start)).toBe(true);
  });

  it("keeps the working hour of an exception opened on an earlier day", () => {
    const data = createSyntheticDataset({ referenceDate: "2026-12-10" });
    const hours = new Set(
      data.exceptions
        .filter((row) => row.openedAt < "2026-12-09T16:00")
        .map((row) => row.openedAt.slice(11, 13)),
    );
    expect(hours.size).toBeGreaterThan(1);
  });
});

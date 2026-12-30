import type { BankDetailKey, MaskedField, Role } from "@orderpilot/shared";
import { callAs } from "./api.js";

// The hold on a vendor's payments after its bank details changed (area 4, ADR
// 0050). No page lists a hold or closes one yet, so a test does it by the API.

const HOLDS = "/governance/bank-holds";

/** As much of a hold as a test reads. */
export interface BankHold {
  readonly id: string;
  readonly openedAt: string;
  /** The number on the paper that opened it. */
  readonly sourceRef: string;
  readonly fields: readonly {
    readonly field: BankDetailKey;
    readonly differs: boolean;
    readonly before: MaskedField;
    readonly after: MaskedField;
  }[];
}

/** The holds that stop a vendor's payments now, as `role` may see them. */
export async function openHoldsOf(
  vendorNo: string,
  role: Role = "FINANCE",
): Promise<readonly BankHold[]> {
  const { status, body } = await callAs(
    role,
    "GET",
    `${HOLDS}?status=open&vendorNo=${vendorNo}`,
  );
  if (status !== 200) {
    throw new Error(`The holds of ${vendorNo} answered ${String(status)}`);
  }
  return (body as { data: BankHold[] }).data;
}

/** One step on a hold: what `callAs` and `expectRefused` take after the role. */
type Step = readonly [method: "POST", route: string, body: object];

/** Finance's step, once the vendor, reached as its record says, knows of no change. */
export const vendorDenies = (hold: BankHold): Step => [
  "POST",
  `${HOLDS}/${hold.id}/verifications`,
  {
    outcome: "rejected",
    // Any moment since the hold was opened counts, and this one is never in the future.
    contactedAt: hold.openedAt,
    contactFromStoredRecord: true,
    reason: "Rang the vendor on the number on record: it knows of no change.",
  },
];

/**
 * The second approver's step after that: what is on record stays. A test never
 * accepts the new details, because they would become the record.
 */
export const keepTheRecord = (hold: BankHold): Step => [
  "POST",
  `${HOLDS}/${hold.id}/clear`,
  {
    resolution: "keep-stored-details",
    reason: "The vendor denies the change, so its record stays.",
  },
];

/** Closes what is still open for a vendor, so that a test starts with one that can be paid. */
export async function closeHoldsOf(vendorNo: string): Promise<void> {
  for (const hold of await openHoldsOf(vendorNo)) {
    for (const [role, step] of [
      ["FINANCE", vendorDenies(hold)],
      ["APPROVER", keepTheRecord(hold)],
    ] as const) {
      const { status } = await callAs(role, ...step);
      if (status !== 200) {
        throw new Error(`${role} ${step[1]} answered ${String(status)}`);
      }
    }
  }
}

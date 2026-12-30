import type { INestApplicationContext } from "@nestjs/common";
import { ConnectorError } from "../connectors/domain/system-connector.js";
import {
  MASTER_DATA_READER,
  type MasterDataReader,
} from "../master-data/domain/master-data-reader.js";
import { BankDetailHoldService } from "./bank-detail-hold.service.js";
import { BankFingerprinter } from "./domain/bank-details.js";

const BY_THE_SEED = {
  actor: { kind: "system", name: "seed" },
  ip: null,
  traceId: "seed",
} as const;

/**
 * Stores each vendor's bank accounts as area 1's reader gives them, so a vendor
 * PI has a record to be compared with. Reads through the port, not a module
 * import, because area 1 will import this module to report details.
 *
 * Safe to run again: a vendor with stored details is left alone, whole. An
 * account that turned up in its record since then is a change, and the seed must
 * not be the way around the two people who accept one.
 */
export async function seedVendorBankBaselines(
  app: INestApplicationContext,
): Promise<string> {
  if (!app.get(BankFingerprinter, { strict: false }).configured) {
    return "skipped: BANK_FINGERPRINT_KEY is not set";
  }
  const reader = app.get<MasterDataReader>(MASTER_DATA_READER, {
    strict: false,
  });
  const control = app.get(BankDetailHoldService, { strict: false });
  let total = 0;
  let recorded = 0;
  try {
    for (const vendor of await reader.vendors()) {
      const accounts = await reader.vendorBankAccounts(vendor.no);
      total += accounts.length;
      recorded += await control.recordFirstSight(
        vendor.no,
        accounts.map((account) => ({
          accountCode: account.code,
          details: account,
        })),
        BY_THE_SEED,
      );
    }
  } catch (error) {
    // The other system may be down at start: say so and let the app boot. A
    // later run stores what is missing, and nothing here guesses a baseline.
    if (error instanceof ConnectorError)
      return "skipped: connector unavailable";
    throw error;
  }
  return `${String(recorded)} vendor bank accounts stored, ${String(total - recorded)} of known vendors left alone`;
}

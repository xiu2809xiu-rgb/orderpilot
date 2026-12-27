import type { INestApplicationContext } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { ConnectorError } from "../connectors/domain/system-connector.js";
import { MASTER_DATA_READER } from "../master-data/domain/master-data-reader.js";
import { seedVendorBankBaselines } from "./bank-baseline-seed.js";
import { BankDetailHoldService } from "./bank-detail-hold.service.js";
import { BankFingerprinter } from "./domain/bank-details.js";

/** Only `get` is used, and by token: a fake that answers for the three it is asked for. */
function appWith(vendors: () => Promise<unknown>): INestApplicationContext {
  const providers = new Map<unknown, unknown>([
    [BankFingerprinter, { configured: true }],
    [
      MASTER_DATA_READER,
      { vendors, vendorBankAccounts: () => Promise.resolve([]) },
    ],
    [BankDetailHoldService, { recordFirstSight: () => Promise.resolve(0) }],
  ]);
  return {
    get: (token: unknown) => providers.get(token),
  } as INestApplicationContext;
}

describe("seedVendorBankBaselines when the connector is down", () => {
  it("skips, and does not stop the start, on a connector error", async () => {
    const app = appWith(() =>
      Promise.reject(new ConnectorError("network", true)),
    );
    await expect(seedVendorBankBaselines(app)).resolves.toBe(
      "skipped: connector unavailable",
    );
  });

  it("still throws any other error", async () => {
    const app = appWith(() => Promise.reject(new Error("a bug")));
    await expect(seedVendorBankBaselines(app)).rejects.toThrow("a bug");
  });

  it("stores what it reads when the connector answers", async () => {
    const app = appWith(() => Promise.resolve([{ no: "V-1" }]));
    await expect(seedVendorBankBaselines(app)).resolves.toBe(
      "0 vendor bank accounts stored, 0 of known vendors left alone",
    );
  });
});

import { Inject, Injectable } from "@nestjs/common";
import type { ChangeInfo } from "../governance/approval-setup.service.js";
import { BankDetailHoldService } from "../governance/bank-detail-hold.service.js";
import {
  MASTER_DATA_READER,
  type MasterDataReader,
} from "./domain/master-data-reader.js";

export interface KnownVendor {
  readonly no: string;
  readonly name: string;
}

/**
 * A vendor by its Business Central number, for a document that asks one to be
 * paid (#633, ADR 0113). A vendor is never found by name, and no bank detail
 * leaves here: the numbers go from the reader to area 4's service inside
 * `rememberBankDetails`, in memory, and to nobody else.
 */
@Injectable()
export class VendorLookup {
  constructor(
    @Inject(MASTER_DATA_READER) private readonly reader: MasterDataReader,
    @Inject(BankDetailHoldService)
    private readonly holds: BankDetailHoldService,
  ) {}

  async find(vendorNo: string): Promise<KnownVendor | null> {
    const vendors = await this.reader.vendors();
    const vendor = vendors.find(({ no }) => no === vendorNo);
    return vendor === undefined ? null : { no: vendor.no, name: vendor.name };
  }

  /** Vendor names by number, for whoever shows a name beside one. */
  async namesOf(
    vendorNos: readonly string[],
  ): Promise<ReadonlyMap<string, string>> {
    const wanted = new Set(vendorNos);
    const vendors = await this.reader.vendors();
    return new Map(
      vendors.filter((v) => wanted.has(v.no)).map((v) => [v.no, v.name]),
    );
  }

  /**
   * Has area 4 store the vendor's bank details from its record, the first time
   * the vendor is met (ADR 0050, decision 3). Nothing happens after that: an
   * account that turns up in the record later is a change, not a first sight.
   */
  async rememberBankDetails(vendorNo: string, by: ChangeInfo): Promise<void> {
    if (await this.holds.knowsVendor(vendorNo)) return;
    const accounts = await this.reader.vendorBankAccounts(vendorNo);
    await this.holds.recordFirstSight(
      vendorNo,
      accounts.map((account) => ({
        accountCode: account.code,
        details: account,
      })),
      by,
    );
  }
}

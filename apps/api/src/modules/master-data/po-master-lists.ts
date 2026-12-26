import { Inject, Injectable } from "@nestjs/common";
import {
  MASTER_DATA_READER,
  type MasterDataCustomer,
  type MasterDataItemCard,
  type MasterDataReader,
} from "./domain/master-data-reader.js";

/** All a PO match may know of a customer: its number and name. */
export type PoMatchCustomer = Pick<MasterDataCustomer, "no" | "name">;

/** All a PO match may know of an item: its identifiers and description. */
export type PoMatchItem = Pick<
  MasterDataItemCard,
  "no" | "partNumber" | "vendorItemNo" | "description"
>;

/**
 * The only door to master data for matching a PO's numbers (P-55). It answers
 * what the matcher needs and nothing more, so a module that imports it cannot
 * read costs, balances, credit limits, tax numbers or addresses, which
 * `MasterDataService` masks by role. The projection is explicit, field by
 * field: a record is never passed through.
 */
@Injectable()
export class PoMasterLists {
  constructor(
    @Inject(MASTER_DATA_READER) private readonly reader: MasterDataReader,
  ) {}

  async customers(): Promise<readonly PoMatchCustomer[]> {
    return (await this.reader.customers()).map((c) => ({
      no: c.no,
      name: c.name,
    }));
  }

  async items(): Promise<readonly PoMatchItem[]> {
    return (await this.reader.itemCards()).map((i) => ({
      no: i.no,
      partNumber: i.partNumber,
      vendorItemNo: i.vendorItemNo,
      description: i.description,
    }));
  }
}

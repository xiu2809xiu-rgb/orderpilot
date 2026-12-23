import { Module } from "@nestjs/common";
import { syntheticSourceProvider } from "../../common/synthetic-source.js";
import { OrderDirectoryModule } from "../orders/directory/order-directory.module.js";
import { MASTER_DATA_READER } from "./domain/master-data-reader.js";
import { MasterDataController } from "./master-data.controller.js";
import { MasterDataService } from "./master-data.service.js";
import { CustomerLookup } from "./customer-lookup.js";
import { ItemLookup } from "./item-lookup.js";
import { PoMasterLists } from "./po-master-lists.js";
import { StockLookup } from "./stock-lookup.js";
import { MockBusinessCentralMasterData } from "./mock-business-central-master-data.js";

/**
 * Area 1: items, customers and vendors, read-only. Today they come from the
 * mock of Business Central. P-20 binds its connector to `MASTER_DATA_READER` here, and
 * nothing else changes.
 */
@Module({
  imports: [OrderDirectoryModule],
  controllers: [MasterDataController],
  providers: [
    syntheticSourceProvider,
    { provide: MASTER_DATA_READER, useClass: MockBusinessCentralMasterData },
    MasterDataService,
    StockLookup,
    CustomerLookup,
    ItemLookup,
    PoMasterLists,
  ],
  // MasterDataService only reads, and masks by role; Spark's stock tool calls it.
  exports: [
    StockLookup,
    CustomerLookup,
    ItemLookup,
    MasterDataService,
    // The order seed matches a PO's numbers against whole lists (P-55). Never
    // export MASTER_DATA_READER itself: it serves costs, balances, credit
    // limits, tax numbers and addresses with no role check, to every importer.
    PoMasterLists,
  ],
})
export class MasterDataModule {}

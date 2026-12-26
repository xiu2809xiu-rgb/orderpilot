import { Module } from "@nestjs/common";
import { syntheticSourceProvider } from "../../common/synthetic-source.js";
import { ConnectorsModule } from "../connectors/connectors.module.js";
import { OrderDirectoryModule } from "../orders/directory/order-directory.module.js";
import { MASTER_DATA_READER } from "./domain/master-data-reader.js";
import { MasterDataController } from "./master-data.controller.js";
import { MasterDataService } from "./master-data.service.js";
import { CustomerLookup } from "./customer-lookup.js";
import { ItemLookup } from "./item-lookup.js";
import { PoMasterLists } from "./po-master-lists.js";
import { StockLookup } from "./stock-lookup.js";
import { ConnectorMasterDataReader } from "./connector-master-data-reader.js";
import { MockBusinessCentralMasterData } from "./mock-business-central-master-data.js";

/**
 * Area 1: items, customers and vendors, read-only. Today they come from the
 * mock of Business Central, through the connector (P-20 step 1); the kinds the
 * app owns stay on the synthetic source.
 */
@Module({
  imports: [OrderDirectoryModule, ConnectorsModule],
  controllers: [MasterDataController],
  providers: [
    syntheticSourceProvider,
    MockBusinessCentralMasterData,
    { provide: MASTER_DATA_READER, useClass: ConnectorMasterDataReader },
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

import { Inject, Injectable } from "@nestjs/common";
import { SYSTEM_CONNECTOR } from "../connectors/system-connector.token.js";
import type { SystemConnector } from "../connectors/domain/system-connector.js";
import type {
  MasterDataBankAccount,
  MasterDataCustomer,
  MasterDataItem,
  MasterDataItemCard,
  MasterDataItemSales,
  MasterDataLastPrice,
  MasterDataPurchaseOrder,
  MasterDataReader,
  MasterDataSalesOrder,
  MasterDataStockLevel,
  MasterDataVendor,
} from "./domain/master-data-reader.js";
import { MockBusinessCentralMasterData } from "./mock-business-central-master-data.js";

/**
 * The reader the app binds: the Business Central kinds (items, customers,
 * vendors, vendor bank accounts and stock) come through the connector, so a
 * different system is a different connector and no consumer changes.
 *
 * Sales orders, purchase orders, last agreed prices and what an item sold are
 * OrderPilot's own concepts (SPR links, shortfall, overdue, a price a customer
 * last paid, a run rate). They stay on the synthetic source until the stories
 * that own them replace them, so the source is a hybrid by design.
 */
@Injectable()
export class ConnectorMasterDataReader implements MasterDataReader {
  constructor(
    @Inject(SYSTEM_CONNECTOR) private readonly connector: SystemConnector,
    @Inject(MockBusinessCentralMasterData)
    private readonly appOwned: MockBusinessCentralMasterData,
  ) {}

  get stockBasis() {
    return this.connector.stockBasis;
  }

  // Not cached or narrowed: the cards are joined to stock from the same look,
  // so a list of items shows one moment of the source.
  async items(): Promise<readonly MasterDataItem[]> {
    const { items, stockLevels } = await this.connector.readTogether([
      "items",
      "stockLevels",
    ]);
    const stockOf = new Map(stockLevels.map((s) => [s.itemNo, s]));
    // The cards set the order: lists page by position. An item with no stock
    // row has had no movements, so its figures are zero.
    return items.map((card) => {
      const stock = stockOf.get(card.no);
      return {
        ...card,
        inventory: stock?.inventory ?? "0",
        qtyOnSalesOrder: stock?.qtyOnSalesOrder ?? "0",
        qtyOnPurchOrder: stock?.qtyOnPurchOrder ?? "0",
      };
    });
  }

  itemCards(): Promise<readonly MasterDataItemCard[]> {
    return this.connector.read("items");
  }

  stockLevelsOf(
    itemNos: readonly string[],
  ): Promise<readonly MasterDataStockLevel[]> {
    return this.connector.read("stockLevels", { itemNos });
  }

  customers(): Promise<readonly MasterDataCustomer[]> {
    return this.connector.read("customers");
  }

  vendors(): Promise<readonly MasterDataVendor[]> {
    return this.connector.read("vendors");
  }

  vendorBankAccounts(
    vendorNo: string,
  ): Promise<readonly MasterDataBankAccount[]> {
    return this.connector.read("vendorBankAccounts", { vendorNo });
  }

  salesOrders(): Promise<readonly MasterDataSalesOrder[]> {
    return this.appOwned.salesOrders();
  }

  purchaseOrders(): Promise<readonly MasterDataPurchaseOrder[]> {
    return this.appOwned.purchaseOrders();
  }

  lastAgreedPrices(
    customerNo: string,
    itemNos: readonly string[],
  ): Promise<readonly MasterDataLastPrice[]> {
    return this.appOwned.lastAgreedPrices(customerNo, itemNos);
  }

  itemSales(
    itemNos: readonly string[],
    months: readonly string[],
  ): Promise<readonly MasterDataItemSales[]> {
    return this.appOwned.itemSales(itemNos, months);
  }
}

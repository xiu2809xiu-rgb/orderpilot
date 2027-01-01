import { Inject, Injectable } from "@nestjs/common";
import {
  itemSales,
  lastAgreedPricesFor,
  type SampleOrder,
  type SyntheticDataset,
} from "@orderpilot/synthetic-data";
import {
  SYNTHETIC_SOURCE,
  type DatasetSource,
} from "../../common/synthetic-source.js";
import { distinctInOrder } from "../connectors/domain/stock-selection.js";
import { mockOverdue, whatIsDue } from "../checks/domain/mock-samples.js";
import { sampleStepFor } from "../checks/domain/mock-status.js";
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

function toSalesOrder(
  order: SampleOrder,
  dataset: SyntheticDataset,
): MasterDataSalesOrder {
  const overdue = mockOverdue(order, dataset.asOf);
  const shortfall = order.stockShortfall;
  const spr = dataset.sprs.find((s) => s.orderNo === order.header.no);
  return {
    no: order.header.no,
    customerNo: order.header.sellToCustomerNo,
    externalDocumentNo: order.header.externalDocumentNo,
    orderDate: order.header.orderDate,
    shipmentDate: order.header.shipmentDate,
    status: sampleStepFor(order.sampleScreenState).status.label,
    total: order.total,
    lines: order.lines.map((line) => ({
      no: line.no,
      qtyToShip: line.qtyToShip,
    })),
    stockShortfall: shortfall && {
      itemNo: shortfall.itemNo,
      ordered: shortfall.ordered,
      availableStock: shortfall.availableStock,
      shortBy: shortfall.shortBy,
      coveredBy: spr?.status === "approved" ? spr.navisionNo : null,
    },
    overdue:
      overdue.overdue && order.step.dueOn
        ? {
            daysOverdue: overdue.daysOverdue,
            what: whatIsDue(order),
            dueDate: order.step.dueOn,
          }
        : null,
  };
}

/**
 * The mock of Business Central's master data, over the synthetic set, mapped to the
 * reader's own records. Status and overdue come from the same mock builders
 * as the tracker, so a customer's overdue count equals the tracker's list.
 * P-20's connector replaces this class. It looks the set up on each call,
 * because the set turns over daily.
 */
@Injectable()
export class MockBusinessCentralMasterData implements MasterDataReader {
  constructor(
    @Inject(SYNTHETIC_SOURCE) private readonly source: DatasetSource,
  ) {}

  // The set leaves a short line out of Qty. on Sales Order while its SPR waits.
  readonly stockBasis = "net-of-held-out" as const;

  items(): Promise<readonly MasterDataItem[]> {
    return Promise.resolve(
      this.source().items.map((item) => ({
        no: item.no,
        description: item.description,
        partNumber: item.partNumber,
        brand: item.brand,
        category: item.category,
        baseUnitOfMeasure: item.baseUnitOfMeasure,
        unitPrice: item.unitPrice,
        unitCost: item.unitCost,
        inventory: item.inventory,
        qtyOnSalesOrder: item.qtyOnSalesOrder,
        qtyOnPurchOrder: item.qtyOnPurchOrder,
        vendorNo: item.vendorNo,
        vendorItemNo: item.vendorItemNo,
      })),
    );
  }

  itemCards(): Promise<readonly MasterDataItemCard[]> {
    return Promise.resolve(
      this.source().items.map((item) => ({
        no: item.no,
        description: item.description,
        partNumber: item.partNumber,
        brand: item.brand,
        category: item.category,
        baseUnitOfMeasure: item.baseUnitOfMeasure,
        unitPrice: item.unitPrice,
        unitCost: item.unitCost,
        vendorNo: item.vendorNo,
        vendorItemNo: item.vendorItemNo,
      })),
    );
  }

  stockLevelsOf(
    itemNos: readonly string[],
  ): Promise<readonly MasterDataStockLevel[]> {
    const byNo = new Map(this.source().items.map((item) => [item.no, item]));
    const levels: MasterDataStockLevel[] = [];
    for (const no of distinctInOrder(itemNos)) {
      const item = byNo.get(no);
      if (item === undefined) continue;
      levels.push({
        itemNo: item.no,
        inventory: item.inventory,
        qtyOnSalesOrder: item.qtyOnSalesOrder,
        qtyOnPurchOrder: item.qtyOnPurchOrder,
      });
    }
    return Promise.resolve(levels);
  }

  customers(): Promise<readonly MasterDataCustomer[]> {
    return Promise.resolve(
      this.source().customers.map((customer) => ({
        no: customer.no,
        name: customer.name,
        countryRegionCode: customer.countryRegionCode,
        currencyCode: customer.currencyCode,
        paymentTermsCode: customer.paymentTermsCode,
        addressLine1: customer.addressLine1,
        addressLine2: customer.addressLine2,
        city: customer.city,
        state: customer.state,
        postalCode: customer.postalCode,
        taxRegistrationNumber: customer.taxRegistrationNumber,
        creditLimitLcy: customer.creditLimitLcy,
        balanceLcy: customer.balanceLcy,
      })),
    );
  }

  vendors(): Promise<readonly MasterDataVendor[]> {
    return Promise.resolve(
      this.source().vendors.map((vendor) => ({
        no: vendor.no,
        name: vendor.name,
        currencyCode: vendor.currencyCode,
        paymentTermsCode: vendor.paymentTermsCode,
        balanceLcy: vendor.balanceLcy,
      })),
    );
  }

  vendorBankAccounts(
    vendorNo: string,
  ): Promise<readonly MasterDataBankAccount[]> {
    return Promise.resolve(
      this.source()
        .vendorBankAccounts.filter((account) => account.vendorNo === vendorNo)
        .map((account) => ({
          code: account.code,
          name: account.name,
          bankAccountNo: account.bankAccountNo,
          swiftCode: account.swiftCode,
          iban: account.iban,
        })),
    );
  }

  salesOrders(): Promise<readonly MasterDataSalesOrder[]> {
    const dataset = this.source();
    return Promise.resolve(
      dataset.orders.map((order) => toSalesOrder(order, dataset)),
    );
  }

  purchaseOrders(): Promise<readonly MasterDataPurchaseOrder[]> {
    return Promise.resolve(
      this.source().purchaseOrders.map((po) => ({
        no: po.no,
        buyFromVendorNo: po.buyFromVendorNo,
        orderDate: po.orderDate,
        expectedReceiptDate: po.expectedReceiptDate,
        status: po.status,
        sprRecordNo: po.sprRecordNo,
        lines: po.lines.map((line) => ({
          no: line.no,
          outstandingQuantity: line.outstandingQuantity,
          unitCost: line.unitCost,
        })),
        total: po.total,
      })),
    );
  }

  lastAgreedPrices(
    customerNo: string,
    itemNos: readonly string[],
  ): Promise<readonly MasterDataLastPrice[]> {
    return Promise.resolve(
      lastAgreedPricesFor(this.source(), customerNo, itemNos),
    );
  }

  /** From the 24 months of history, which the orders entered here never join. */
  itemSales(
    itemNos: readonly string[],
    months: readonly string[],
  ): Promise<readonly MasterDataItemSales[]> {
    const held = itemSales(this.source());
    const missing = months.filter((month) => !held.months.includes(month));
    if (missing.length > 0) {
      return Promise.reject(
        new Error(`The sales history does not hold ${missing.join(", ")}`),
      );
    }
    const asked = months.map((month) => held.months.indexOf(month));
    return Promise.resolve(
      distinctInOrder(itemNos).flatMap((itemNo) => {
        const units = held.unitsOf.get(itemNo);
        if (units === undefined) return [];
        const first = units.findIndex((sold) => sold > 0);
        return [
          {
            itemNo,
            units: asked.map((at) => String(units[at] ?? 0)),
            firstSoldIn: held.months[first] ?? null,
          },
        ];
      }),
    );
  }
}

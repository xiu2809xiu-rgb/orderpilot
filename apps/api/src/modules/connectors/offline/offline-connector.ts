import type { SyntheticDataset } from "@orderpilot/synthetic-data";
import type { DatasetSource } from "../../../common/synthetic-source.js";
import type { RecordMap } from "../domain/records.js";
import { onlyRequested } from "../domain/stock-selection.js";
import {
  ConnectorError,
  RECORD_KINDS,
  type ConnectorHealth,
  type RecordKind,
  type RecordQuery,
  type RecordsOf,
  type RecordsTogether,
  type SystemConnector,
} from "../domain/system-connector.js";

export const OFFLINE_CONNECTOR_ID = "offline";

type Mapper<K extends RecordKind> = (
  dataset: SyntheticDataset,
  query: RecordQuery,
) => RecordsOf<K>;

const mappers: { readonly [K in RecordKind]: Mapper<K> } = {
  items: (dataset) =>
    dataset.items.map((item) => ({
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
  customers: (dataset) =>
    dataset.customers.map((customer) => ({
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
  vendors: (dataset) =>
    dataset.vendors.map((vendor) => ({
      no: vendor.no,
      name: vendor.name,
      currencyCode: vendor.currencyCode,
      paymentTermsCode: vendor.paymentTermsCode,
      balanceLcy: vendor.balanceLcy,
    })),
  vendorBankAccounts: (dataset, query) =>
    dataset.vendorBankAccounts
      .filter(
        (account) =>
          query.vendorNo === undefined || account.vendorNo === query.vendorNo,
      )
      .map((account) => ({
        code: account.code,
        name: account.name,
        bankAccountNo: account.bankAccountNo,
        swiftCode: account.swiftCode,
        iban: account.iban,
      })),
  stockLevels: (dataset, query) => {
    const levels = dataset.items.map((item) => ({
      itemNo: item.no,
      inventory: item.inventory,
      qtyOnSalesOrder: item.qtyOnSalesOrder,
      qtyOnPurchOrder: item.qtyOnPurchOrder,
    }));
    return query.itemNos === undefined
      ? levels
      : onlyRequested(levels, query.itemNos);
  },
};

/**
 * The connector for the synthetic set: today's mapping of it to the app's
 * records, behind the port. It needs no network and no settings, and it is the
 * only connector, labelled Mock wherever its data is shown. It looks the set
 * up once per call, because the set turns over daily, and keeps its order.
 */
export class OfflineConnector implements SystemConnector {
  readonly id = OFFLINE_CONNECTOR_ID;
  readonly label = "Mock Business Central (Synthetic demo data)";
  readonly mock = true;
  // The set leaves a short line out of Qty. on Sales Order while its SPR waits.
  readonly stockBasis = "net-of-held-out" as const;
  // The default source takes no writes: a twin would be a second implementation to keep in step (ADR 0102).
  readonly writable = false;

  constructor(private readonly source: DatasetSource) {}

  supports(kind: RecordKind): boolean {
    return RECORD_KINDS.includes(kind);
  }

  read<K extends RecordKind>(
    kind: K,
    query: RecordQuery = {},
  ): Promise<RecordsOf<K>> {
    return this.answer(() => this.mapOne(kind, this.source(), query));
  }

  readTogether<K extends RecordKind>(
    kinds: readonly K[],
  ): Promise<RecordsTogether<K>> {
    return this.answer(() => {
      const dataset = this.source();
      const answer: Partial<Record<K, readonly RecordMap[K][]>> = {};
      for (const kind of kinds) answer[kind] = this.mapOne(kind, dataset, {});
      return answer as RecordsTogether<K>;
    });
  }

  /** A failure is a rejected promise, as a network connector's would be. */
  private answer<T>(work: () => T): Promise<T> {
    try {
      return Promise.resolve(work());
    } catch (error) {
      return Promise.reject(
        error instanceof Error ? error : new Error("failed"),
      );
    }
  }

  health(): Promise<ConnectorHealth> {
    return Promise.resolve({
      status: "up",
      checkedAt: new Date().toISOString(),
      detail: "In-process synthetic data",
    });
  }

  private mapOne<K extends RecordKind>(
    kind: K,
    dataset: SyntheticDataset,
    query: RecordQuery,
  ): RecordsOf<K> {
    if (!this.supports(kind)) throw new ConnectorError("unsupported", false);
    const mapper: Mapper<K> = mappers[kind];
    return mapper(dataset, query);
  }
}

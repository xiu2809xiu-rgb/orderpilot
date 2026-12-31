import { Inject, Injectable } from "@nestjs/common";
import {
  DOCUMENT_KINDS,
  type AuditPackScope,
  type Role,
} from "@orderpilot/shared";
import type {
  OrderDocument,
  SyntheticDataset,
} from "@orderpilot/synthetic-data";
import { ConflictError, NotFoundError } from "../../common/domain-error.js";
import { isWithin, singaporeMonth } from "../../common/period.js";
import {
  SYNTHETIC_SOURCE,
  type DatasetSource,
} from "../../common/synthetic-source.js";
import type { LooseWhere } from "../documents/document-pack.repository.js";
import {
  DocumentPackService,
  type PackDocument,
} from "../documents/document-pack.service.js";
import type { DocumentActor } from "../documents/document-types.js";
import { CustomerLookup } from "../master-data/customer-lookup.js";
import { VendorLookup } from "../master-data/vendor-lookup.js";
import {
  ORDER_DIRECTORY,
  type OrderDirectory,
} from "../orders/domain/order-directory.js";
import type { OrderFacts } from "../orders/domain/order-facts.js";
import { OrderMasking } from "../orders/domain/order-masking.js";
import { WorkflowOrderStatusReader } from "../workflows/workflow-order-status-reader.js";
import type { PackPaper, PackPlan } from "./domain/pack-types.js";
import { monthInWords } from "./domain/pack-words.js";
import { SamplePapers } from "./sample-papers.js";

/** What a scope means: its name, its orders, and which other papers belong to it. */
interface Chosen {
  readonly title: string;
  readonly orders: readonly OrderFacts[];
  readonly loose: LooseWhere | null;
}

/** A draft is nobody's order yet and a void one never was. A sample is always an order. */
function isPlaced({ captureState }: OrderFacts): boolean {
  return captureState === null || captureState === "submitted";
}

/**
 * Works out what an audit pack holds, before any file is read (P-94, ADR 0131):
 * the orders of the scope with every paper they have, and the papers of the
 * scope that hang on none of them. A sample's papers come from the set of the
 * day and a stored order's from the documents, so both read the same.
 */
@Injectable()
export class PackPlanner {
  private readonly masking = new OrderMasking();

  constructor(
    @Inject(ORDER_DIRECTORY) private readonly directory: OrderDirectory,
    @Inject(SYNTHETIC_SOURCE) private readonly samples: DatasetSource,
    @Inject(CustomerLookup) private readonly customers: CustomerLookup,
    @Inject(VendorLookup) private readonly vendors: VendorLookup,
    @Inject(WorkflowOrderStatusReader)
    private readonly workflow: WorkflowOrderStatusReader,
    @Inject(DocumentPackService)
    private readonly documents: DocumentPackService,
    @Inject(SamplePapers) private readonly drawings: SamplePapers,
  ) {}

  async plan(
    actor: DocumentActor,
    scope: AuditPackScope,
    traceId: string,
  ): Promise<PackPlan> {
    const dataset = this.samples();
    const { title, orders, loose } = await this.chosen(scope, dataset);
    const orderNos = orders.map(({ orderNo }) => orderNo);
    const [ofOrders, ofNone, names, standings] = await Promise.all([
      this.documents.ofOrders(actor, orderNos),
      loose === null ? [] : this.documents.loose(actor, loose, orderNos),
      this.customers.namesOf(orders.map(({ customerNo }) => customerNo)),
      this.workflow.standingOf(orderNos),
    ]);
    const stored = Map.groupBy(ofOrders, ({ orderNo }) => orderNo);
    const drawn = new Map(
      dataset.orders.map((order) => [order.header.no, order.documents]),
    );
    const inOrder = [...orders].sort(
      (a, b) =>
        a.orderDate.localeCompare(b.orderDate) ||
        a.orderNo.localeCompare(b.orderNo),
    );
    return {
      scope,
      title,
      orders: inOrder.map((facts) => ({
        orderNo: facts.orderNo,
        customerNo: facts.customerNo,
        customerName:
          facts.customerName ?? names.get(facts.customerNo) ?? facts.customerNo,
        poNo: facts.externalDocumentNo,
        orderDate: facts.orderDate,
        currencyCode: facts.currencyCode,
        total: this.masking.amount(actor.role, facts.total),
        // A sample that somebody has moved on in the demo stands where the workflow has it.
        status: standings.get(facts.orderNo)?.label ?? facts.workflowStatus,
        papers:
          facts.source === "sample"
            ? inTheOrderTheyCame(
                (drawn.get(facts.orderNo) ?? []).map((paper) =>
                  this.sample(actor.role, dataset, paper),
                ),
              )
            : (stored.get(facts.orderNo) ?? []).map((document) =>
                this.stored(document, traceId),
              ),
      })),
      loose: ofNone.map((document) => this.stored(document, traceId)),
    };
  }

  private async chosen(
    { kind, value }: AuditPackScope,
    dataset: SyntheticDataset,
  ): Promise<Chosen> {
    switch (kind) {
      case "order": {
        const order = await this.directory.find(value);
        if (order === null) throw new NotFoundError(`Order ${value}`);
        if (!isPlaced(order)) {
          throw new ConflictError("Only a submitted order has an audit pack.", [
            { path: "value", message: "order_not_submitted" },
          ]);
        }
        return { title: `Order ${value}`, orders: [order], loose: null };
      }
      case "customer": {
        const name = (await this.customers.namesOf([value])).get(value);
        if (name === undefined) throw new NotFoundError(`Customer ${value}`);
        return {
          title: `${name} (${value})`,
          orders: await this.ordersWhere(
            ({ customerNo }) => customerNo === value,
          ),
          loose: { customerNo: value },
        };
      }
      case "vendor": {
        const vendor = await this.vendors.find(value);
        if (vendor === null) throw new NotFoundError(`Vendor ${value}`);
        // Nothing here ties a sales order to a vendor. Its purchase orders come with P-101.
        return {
          title: `${vendor.name} (${vendor.no})`,
          orders: [],
          loose: { vendorNo: vendor.no },
        };
      }
      case "month": {
        const month = singaporeMonth(value);
        const busy = new Set(await this.documents.ordersWithPapers(month));
        for (const { header, documents } of dataset.orders) {
          const came = documents.some(
            ({ receivedAt }) =>
              receivedAt !== null && isWithin(month, new Date(receivedAt)),
          );
          if (came) busy.add(header.no);
        }
        return {
          title: monthInWords(value),
          orders: await this.ordersWhere(
            ({ orderNo, orderDate }) =>
              orderDate.startsWith(value) || busy.has(orderNo),
          ),
          loose: { cameIn: month },
        };
      }
    }
  }

  private async ordersWhere(
    belongs: (order: OrderFacts) => boolean,
  ): Promise<readonly OrderFacts[]> {
    const orders = await this.directory.list();
    return orders.filter((order) => isPlaced(order) && belongs(order));
  }

  private sample(
    role: Role,
    dataset: SyntheticDataset,
    paper: OrderDocument,
  ): PackPaper {
    const { type, number, orderNo, receivedAt, dueDate, confirmedBy } = paper;
    return {
      type,
      number,
      orderNo,
      cameIn: receivedAt === null ? null : new Date(receivedAt),
      due: dueDate,
      checked:
        confirmedBy === null
          ? null
          : { by: confirmedBy, at: null, typeOnly: false },
      file: receivedAt === null ? null : this.sampleFile(role, dataset, paper),
    };
  }

  private sampleFile(
    role: Role,
    dataset: SyntheticDataset,
    paper: OrderDocument,
  ): PackPaper["file"] {
    const file = this.drawings.fileOf(dataset, paper);
    if (file === null) return { leftOut: "NO_FILE" };
    // Of the four that can be drawn, only a packing list prints no price.
    return paper.type === "PACKING_LIST" || this.masking.canSeeAmount(role)
      ? file
      : { leftOut: "PRICES" };
  }

  private stored(document: PackDocument, traceId: string): PackPaper {
    const { id, type, number, orderNo, cameIn, checked, file } = document;
    return {
      type,
      number,
      orderNo,
      cameIn,
      due: null,
      checked,
      file:
        "leftOut" in file
          ? file
          : {
              extension: DOCUMENT_KINDS[file.kind].extensions[0],
              byteSize: file.byteSize,
              read: () => this.documents.read({ id, file }, traceId),
            },
    };
  }
}

/** Oldest first, and what is only expected after that, the soonest due first. */
function inTheOrderTheyCame(papers: readonly PackPaper[]): PackPaper[] {
  const at = ({ cameIn, due }: PackPaper) =>
    cameIn === null ? `~${due ?? "~"}` : cameIn.toISOString();
  return [...papers].sort((a, b) =>
    at(a) < at(b) ? -1 : at(a) > at(b) ? 1 : 0,
  );
}

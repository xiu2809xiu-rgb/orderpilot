import type { Role } from "@orderpilot/shared";
import {
  createSyntheticDataset,
  type SyntheticDataset,
} from "@orderpilot/synthetic-data";
import type { DocumentPackService } from "../../documents/document-pack.service.js";
import type { DocumentActor } from "../../documents/document-types.js";
import { CustomerLookup } from "../../master-data/customer-lookup.js";
import { MockBusinessCentralMasterData } from "../../master-data/mock-business-central-master-data.js";
import type { VendorLookup } from "../../master-data/vendor-lookup.js";
import { SampleOrderSource } from "../../orders/directory/sample-order-source.js";
import type { OrderDirectory } from "../../orders/domain/order-directory.js";
import type { OrderFacts } from "../../orders/domain/order-facts.js";
import { maskFlow } from "../../workflows/domain/flow-view.js";
import { MockWorkflowReadModel } from "../../workflows/mock-workflow-read-model.js";
import type { OrderRecord } from "../../workflows/order-record-reader.js";
import type { WorkflowOrderStatusReader } from "../../workflows/workflow-order-status-reader.js";
import { PackPlanner } from "../pack-planner.js";
import { SamplePapers } from "../sample-papers.js";

export const REQUEST = { ip: null, traceId: "pack-trace" };

export function actor(role: Role = "SUPPORT"): DocumentActor {
  return {
    userId: "018f0000-0000-7000-8000-000000000001",
    role,
    displayName: "Mei Tan",
    demo: false,
    sessionId: "018f0000-0000-7000-8000-000000000002",
  };
}

export type FakeDocuments = Pick<
  DocumentPackService,
  "ofOrders" | "loose" | "ordersWithPapers" | "read"
>;
const NO_DOCUMENTS: FakeDocuments = {
  ofOrders: () => Promise.resolve([]),
  loose: () => Promise.resolve([]),
  ordersWithPapers: () => Promise.resolve([]),
  read: () => Promise.resolve(null),
};

export interface PlannerOptions {
  readonly dataset?: SyntheticDataset;
  readonly stored?: readonly OrderFacts[];
  readonly documents?: Partial<FakeDocuments>;
  readonly standings?: Awaited<
    ReturnType<WorkflowOrderStatusReader["standingOf"]>
  >;
}

/** The real planner over the sample set, with what is stored handed in. */
export function plannerOf({
  dataset = createSyntheticDataset(),
  stored = [],
  documents = {},
  standings = new Map(),
}: PlannerOptions = {}): PackPlanner {
  const source = () => dataset;
  const samples = new SampleOrderSource(source);
  const reader = new MockBusinessCentralMasterData(source);
  const directory: OrderDirectory = {
    list: async () => [...(await samples.list()), ...stored],
    find: async (orderNo) =>
      (await samples.find(orderNo)) ??
      stored.find((order) => order.orderNo === orderNo) ??
      null,
  };
  const vendors: Pick<VendorLookup, "find"> = {
    find: async (vendorNo) =>
      (await reader.vendors()).find(({ no }) => no === vendorNo) ?? null,
  };
  const given: FakeDocuments = { ...NO_DOCUMENTS, ...documents };
  return new PackPlanner(
    directory,
    source,
    new CustomerLookup(reader),
    vendors as VendorLookup,
    {
      standingOf: () => Promise.resolve(standings),
    } as unknown as WorkflowOrderStatusReader,
    given as DocumentPackService,
    new SamplePapers(),
  );
}

/** What area 2's reader has of a sample that nobody has moved on, masked for the role. */
export function recordsOf(
  dataset: SyntheticDataset,
  role: Role = "SUPPORT",
): (orderNo: string) => Promise<OrderRecord | null> {
  const model = new MockWorkflowReadModel(() => dataset);
  return async (orderNo) => {
    const flow = await model.flowOf(orderNo);
    return (
      flow && { flow: maskFlow(flow, role), before: flow.timeline, moves: [] }
    );
  };
}

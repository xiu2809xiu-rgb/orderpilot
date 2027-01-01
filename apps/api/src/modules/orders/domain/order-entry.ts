import type {
  PoRevisionState,
  Role,
  SalesOrderShortage,
} from "@orderpilot/shared";
import type { OrderFacts } from "./order-facts.js";

/**
 * An order with what the list needs beside its facts: the items it falls
 * short on, largest gap first. An order is "waiting on stock" when this is
 * not empty.
 */
export interface OrderEntry {
  readonly facts: OrderFacts;
  readonly shortages: readonly SalesOrderShortage[];
  /**
   * The team that holds a submitted stored order in area 2's workflow,
   * overlaid with its label after paging (ADR 0073, decision 8). Absent
   * before the overlay and on every other order.
   */
  readonly workflowOwnerRole?: Role | null;
  /** Whether that workflow takes another PO version of it, overlaid with its label. */
  readonly poRevision?: PoRevisionState | undefined;
}

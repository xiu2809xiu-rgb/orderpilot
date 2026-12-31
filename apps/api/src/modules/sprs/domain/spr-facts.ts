import type { OrderSource, Role, SprState } from "@orderpilot/shared";

/** Where an SPR stands, and the team whose move it waits for since when. */
export interface SprStanding {
  readonly state: SprState;
  readonly held: { readonly by: Role; readonly since: string } | null;
}

/**
 * An SPR as the directory hands it on: what it asks for and where it stands.
 * It carries numbers and no names, and its unit cost in plain form, so whoever
 * shows it masks the cost and what is worked out from it.
 */
export interface SprFacts extends SprStanding {
  readonly recordNo: string;
  readonly source: OrderSource;
  readonly itemNo: string;
  readonly vendorNo: string;
  readonly quantity: string;
  readonly unitCost: string;
  readonly currencyCode: string;
  readonly requestedBy: string;
  readonly requestedAt: string;
  readonly needBy: string;
  readonly purchaseOrderNo: string | null;
  /** The order that a sample covers. */
  readonly orderNo: string;
}

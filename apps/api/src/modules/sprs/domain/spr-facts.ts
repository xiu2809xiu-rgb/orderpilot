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
  /** Who asked for it, and when. Null while it is a draft or only suggested. */
  readonly requestedBy: string | null;
  readonly requestedAt: string | null;
  /** Null while a draft has no day yet. */
  readonly needBy: string | null;
  /** Business Central's number of the purchase order that a sample came with. */
  readonly purchaseOrderNo: string | null;
  /** The order that a sample covers. Null for a stored one: it is raised from stock. */
  readonly orderNo: string | null;
}

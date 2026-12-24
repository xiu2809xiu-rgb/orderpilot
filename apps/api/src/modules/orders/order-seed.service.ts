import { Inject, Injectable } from "@nestjs/common";
import type { OrderSeed } from "@orderpilot/shared";
import { OrderSourceGate, type SourceCaller } from "./order-source.gate.js";

/**
 * The seed of an order from a confirmed customer PO: what a person confirmed,
 * matched to Business Central numbers. It writes nothing but the audit row of
 * a refusal, and the documents gate has already applied the price rule, the
 * live check and the owner scope (the same 403 and 404 as the fields route).
 */
@Injectable()
export class OrderSeedService {
  constructor(
    @Inject(OrderSourceGate) private readonly gate: OrderSourceGate,
  ) {}

  forDocument(caller: SourceCaller, documentId: string): Promise<OrderSeed> {
    return this.gate.seedOf(caller, documentId);
  }
}

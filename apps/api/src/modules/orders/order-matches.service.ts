import { Inject, Injectable } from "@nestjs/common";
import type { OrderMatches, Role } from "@orderpilot/shared";
import { PoMasterLists } from "../master-data/po-master-lists.js";
import { buildOrderMatches } from "./domain/order-matches.js";
import { PoMasterMatcher } from "./domain/po-master-match.js";
import { OrdersService } from "./orders.service.js";

/**
 * The customer and item matches of one order, for the order page (#511). It
 * reads the order the way the order route does, so an unknown number is the
 * same 404 and a stored order and a sample take one rule. It reads master
 * data through the matcher's own projection: no cost, credit or address.
 */
@Injectable()
export class OrderMatchesService {
  constructor(
    @Inject(OrdersService) private readonly orders: OrdersService,
    @Inject(PoMasterLists) private readonly lists: PoMasterLists,
  ) {}

  async forOrder(orderNo: string, role: Role): Promise<OrderMatches> {
    const order = await this.orders.one(orderNo, role);
    const [customers, items] = await Promise.all([
      this.lists.customers(),
      this.lists.items(),
    ]);
    return {
      orderNo: order.orderNo,
      rows: buildOrderMatches(order, new PoMasterMatcher(customers, items)),
    };
  }
}

import { Inject, Injectable } from "@nestjs/common";
import { DomainError, NotFoundError } from "../../common/domain-error.js";
import { OrderMasking } from "../orders/domain/order-masking.js";
import { DraftAuditor } from "./draft-auditor.js";
import type { DraftCaller } from "./draft-caller.js";
import type { DraftOrder } from "./domain/draft-order.js";
import { DraftOrderReader } from "./draft-order.reader.js";
import { DraftRepository, type StoredDraft } from "./draft.repository.js";

/** A draft with the order it is about, which only a draft about an order has. */
export interface OwnDraft {
  readonly row: StoredDraft;
  readonly order: DraftOrder | null;
}

/** Who may open a draft: the checks every route of the drafts module makes before it reads or changes one. */
@Injectable()
export class DraftAccess {
  private readonly masking = new OrderMasking();

  constructor(
    @Inject(DraftRepository) private readonly drafts: DraftRepository,
    @Inject(DraftOrderReader) private readonly orders: DraftOrderReader,
    @Inject(DraftAuditor) private readonly auditor: DraftAuditor,
  ) {}

  /**
   * A person's text can hold a price and cannot be masked field by field, so a
   * role that may not see prices reads no draft, even if the matrix grants it
   * drafts.read. The defaults never grant it, and a test says so; this is the
   * second line, as for documents.review.
   */
  async assertMayReadPrices(caller: DraftCaller): Promise<void> {
    if (this.masking.canSeeAmount(caller.role)) return;
    await this.auditor.refuse(caller, "price-masked", null);
    throw new DomainError(
      "FORBIDDEN",
      "This role may not see prices, so it may not read draft messages.",
    );
  }

  /** The draft, if the person may open its order: an unknown id and an order they cannot open answer alike. */
  async own(caller: DraftCaller, id: string): Promise<OwnDraft> {
    const row = await this.drafts.find(id);
    if (row === null) throw new NotFoundError("Draft");
    if (row.subjectType !== "ORDER") return { row, order: null };
    const order = await this.orders.open(row.subjectNo, caller.role);
    if (order === null) throw new NotFoundError("Draft");
    return { row, order };
  }
}

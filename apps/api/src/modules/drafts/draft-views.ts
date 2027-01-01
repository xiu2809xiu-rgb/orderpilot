import { Inject, Injectable } from "@nestjs/common";
import type { Draft } from "@orderpilot/shared";
import { UserRepository } from "../../users/user.repository.js";
import type { DraftOrder } from "./domain/draft-order.js";
import { draftOf, peopleOf, type PersonNames } from "./draft.mapper.js";
import type { StoredDraft } from "./draft.repository.js";

/**
 * Stored drafts as answers, with the display names of the people behind them
 * (ADR 0104). The names of a whole page are read in one query.
 */
@Injectable()
export class DraftViews {
  constructor(@Inject(UserRepository) private readonly users: UserRepository) {}

  /** `orders` holds the order of each row that is about one, by its number. */
  async many(
    rows: readonly StoredDraft[],
    orders: ReadonlyMap<string, DraftOrder>,
  ): Promise<Draft[]> {
    const names = await this.namesFor(rows);
    return rows.map((row) =>
      draftOf(row, names, orders.get(row.subjectNo) ?? null),
    );
  }

  async one(row: StoredDraft, order: DraftOrder | null): Promise<Draft> {
    return draftOf(row, await this.namesFor([row]), order);
  }

  /**
   * `alsoIds` names a person the rows do not hold yet: the sender reads the
   * names before it sends, so no query is left to fail once a message has left.
   */
  namesFor(
    rows: readonly StoredDraft[],
    alsoIds: readonly string[] = [],
  ): Promise<PersonNames> {
    return this.users.namesByIds([...new Set([...peopleOf(rows), ...alsoIds])]);
  }
}

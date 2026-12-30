import { Inject, Injectable } from "@nestjs/common";
import {
  orderSourceOf,
  type CheckException,
  type ExceptionQuery,
} from "@orderpilot/shared";
import { MockChecksRepository } from "./mock-checks.repository.js";

/**
 * The exceptions queue over mock rows. It lists, newest first, a page at a
 * time. Opening, assigning, resolving and escalating are area 3's flow
 * (starter story D-3); the `CheckException` table is empty until then. An
 * exception is as real as its order, so once that table's rows are listed here
 * beside the mock ones, `source` tells them apart with no further change (#703).
 */
@Injectable()
export class ExceptionsService {
  constructor(
    @Inject(MockChecksRepository) private readonly repo: MockChecksRepository,
  ) {}

  list(query: ExceptionQuery): {
    items: CheckException[];
    page: number;
    pageSize: number;
    total: number;
    samples: number;
  } {
    const search = query.search?.toLowerCase();
    const state = query.state ?? "OPEN";
    const matching = this.repo
      .exceptions()
      .filter(
        (e) =>
          (state === "ALL" || e.state === state) &&
          (!search ||
            [e.orderNo, e.customerNo, e.customerName, e.ruleLabel, e.summary]
              .join(" ")
              .toLowerCase()
              .includes(search)),
      );
    const all = matching
      .filter((e) => !query.source || orderSourceOf(e.orderNo) === query.source)
      .sort((a, b) => b.openedAt.localeCompare(a.openedAt));
    const start = (query.page - 1) * query.pageSize;
    return {
      items: all.slice(start, start + query.pageSize),
      page: query.page,
      pageSize: query.pageSize,
      total: all.length,
      samples: matching.filter((e) => orderSourceOf(e.orderNo) === "sample")
        .length,
    };
  }
}

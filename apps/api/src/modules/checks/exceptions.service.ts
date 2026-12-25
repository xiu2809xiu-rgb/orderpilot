import { Inject, Injectable } from "@nestjs/common";
import type { CheckException, ExceptionQuery, Role } from "@orderpilot/shared";
import { searchTextOf, toExceptionView } from "./domain/exception-view.js";
import { MockChecksRepository } from "./mock-checks.repository.js";

/**
 * The exceptions queue over mock rows. It lists, newest first, a page at a
 * time. Each row is masked for the person asking before the search reads it
 * (#291), so a search cannot find a row by a figure they cannot see.
 * Opening, assigning, resolving and escalating are area 3's flow (starter
 * story D-3); the `CheckException` table is empty until then.
 */
@Injectable()
export class ExceptionsService {
  constructor(
    @Inject(MockChecksRepository) private readonly repo: MockChecksRepository,
  ) {}

  list(
    query: ExceptionQuery,
    viewer: Role,
  ): {
    items: CheckException[];
    page: number;
    pageSize: number;
    total: number;
  } {
    const search = query.search?.toLowerCase();
    const state = query.state ?? "OPEN";
    const all = this.repo
      .exceptions()
      .filter((e) => state === "ALL" || e.state === state)
      .map((e) => toExceptionView(e, viewer))
      .filter((e) => !search || searchTextOf(e).includes(search))
      .sort((a, b) => b.openedAt.localeCompare(a.openedAt));
    const start = (query.page - 1) * query.pageSize;
    return {
      items: all.slice(start, start + query.pageSize),
      page: query.page,
      pageSize: query.pageSize,
      total: all.length,
    };
  }
}

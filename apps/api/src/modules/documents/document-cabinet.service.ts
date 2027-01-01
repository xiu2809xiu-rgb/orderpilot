import { Inject, Injectable } from "@nestjs/common";
import {
  DOCUMENT_FOUND_PARTS_MAX,
  LISTED_DOCUMENT_STATUSES,
  statusesInState,
  type DocumentChoices,
  type DocumentList,
  type DocumentListQuery,
  type Role,
} from "@orderpilot/shared";
import { UserRepository } from "../../users/user.repository.js";
import {
  DocumentCabinetRepository,
  type CabinetFilter,
  type CabinetPage,
  type CabinetReach,
} from "./document-cabinet.repository.js";
import { DocumentCloseRepository } from "./document-close.repository.js";
import type { DocumentActor } from "./document-types.js";
import { toListRow } from "./document-view.js";
import { searchWays } from "./domain/cabinet-search.js";
import { filingKey } from "./domain/document-filing-record.js";
import { dedupeScopeOf } from "./domain/document-scope.js";
import type { FoundParts } from "./domain/found-parts.js";
import { TypedNumbers } from "./domain/typed-numbers.js";

/** A page of the cabinet, and how the search came to it. */
interface Found extends CabinetPage {
  readonly parts: FoundParts;
  /** True when nothing that the filters let through holds what was typed, and these only come close. */
  readonly close: boolean;
}

const NOTHING: Found = { rows: [], total: 0, parts: new Map(), close: false };

/** What a caller of ours adds to the rule of who may read a document. No request can. */
export type CabinetNarrowing = Pick<CabinetFilter, "attestedOnly">;

/**
 * The document cabinet (P-92 step 2, ADR 0130): a page of the caller's own
 * documents, found from one search box and a few filters. It has the read rule
 * of one document (ADR 0094): the same scope, and never a deleted upload.
 */
@Injectable()
export class DocumentCabinetService {
  constructor(
    @Inject(DocumentCabinetRepository)
    private readonly cabinet: DocumentCabinetRepository,
    @Inject(DocumentCloseRepository)
    private readonly close: DocumentCloseRepository,
    @Inject(UserRepository) private readonly users: UserRepository,
  ) {}

  async list(
    actor: DocumentActor,
    query: DocumentListQuery,
    narrowed: CabinetNarrowing = {},
  ): Promise<DocumentList> {
    const filter = { ...(await this.filterOf(actor, query)), ...narrowed };
    const found = await this.find(filter, query);
    const roles = await this.rolesOf(found.rows.map((row) => row.uploadedById));
    return {
      data: found.rows.map((row) =>
        toListRow(row, {
          viewer: actor.role,
          storedBy: roles.get(row.uploadedById) ?? null,
          foundParts: (found.parts.get(row.id) ?? []).slice(
            0,
            DOCUMENT_FOUND_PARTS_MAX,
          ),
        }),
      ),
      meta: {
        page: query.page,
        pageSize: query.pageSize,
        total: found.total,
        close: found.close,
      },
    };
  }

  /** What there is to look through, for a search that found nothing. */
  reach(
    actor: DocumentActor,
    narrowed: CabinetNarrowing = {},
  ): Promise<CabinetReach> {
    return this.cabinet.reach({
      dedupeScope: dedupeScopeOf(actor),
      ...narrowed,
    });
  }

  /** What the filters can offer the caller. */
  async choices(actor: DocumentActor): Promise<DocumentChoices> {
    const dedupeScope = dedupeScopeOf(actor);
    const [{ companies, poNumbers }, storers] = await Promise.all([
      this.cabinet.choices(dedupeScope),
      this.cabinet.storersOf(dedupeScope),
    ]);
    const roles = await this.rolesOf(storers);
    return {
      companies: [...companies],
      poNumbers: [...poNumbers],
      storedBy: [...new Set(roles.values())].sort(),
    };
  }

  /**
   * What holds what was typed, in one piece and then word by word, and only when
   * nothing does, what comes close to it (ADR 0130). All of it within the
   * filters. The total decides, so every page of a search is found in the same way.
   */
  private async find(
    filter: CabinetFilter,
    query: DocumentListQuery,
  ): Promise<Found> {
    if (query.search === undefined) {
      return { ...NOTHING, ...(await this.cabinet.page(filter, [], query)) };
    }
    const ways = searchWays(query.search);
    for (const terms of ways) {
      const page = await this.cabinet.page(filter, terms, query);
      if (page.total === 0) continue;
      const parts = await this.cabinet.partsHolding(idsOf(page.rows), terms);
      return { ...page, parts, close: false };
    }
    // Its words first here, because in one piece a short word is lost: "PI
    // Quilon" would come close to every document of Quillon.
    for (const terms of ways.toReversed()) {
      const typed = new TypedNumbers(terms);
      const alike = await this.close.documentsCloseTo(
        filter.dedupeScope,
        terms,
      );
      const close = alike.filter((one) => typed.areAlmostIn(one));
      const page = await this.cabinet.pageAmong(filter, idsOf(close), query);
      if (page.total === 0) continue;
      const parts = await this.close.partsCloseTo(idsOf(page.rows), terms);
      return { ...page, parts, close: true };
    }
    return NOTHING;
  }

  private async filterOf(
    actor: DocumentActor,
    query: DocumentListQuery,
  ): Promise<CabinetFilter> {
    const dedupeScope = dedupeScopeOf(actor);
    return {
      dedupeScope,
      statuses:
        query.state === undefined
          ? LISTED_DOCUMENT_STATUSES
          : statusesInState(query.state),
      type: query.type,
      company: query.company,
      poKey: filingKey(query.poNo) ?? undefined,
      documentDateFrom: query.documentDateFrom,
      documentDateTo: query.documentDateTo,
      storedByIds:
        query.storedBy === undefined
          ? undefined
          : await this.storersWith(dedupeScope, query.storedBy),
    };
  }

  /** The accounts of one role that stored a document of this scope. */
  private async storersWith(
    dedupeScope: string,
    role: Role,
  ): Promise<readonly string[]> {
    const storers = await this.cabinet.storersOf(dedupeScope);
    const roles = await this.rolesOf(storers);
    return storers.filter((id) => roles.get(id) === role);
  }

  private async rolesOf(
    ids: readonly string[],
  ): Promise<ReadonlyMap<string, Role>> {
    const people = await this.users.findRefsByIds([...new Set(ids)]);
    return new Map(people.map((person) => [person.id, person.role]));
  }
}

const idsOf = (rows: readonly { readonly id: string }[]): readonly string[] =>
  rows.map((row) => row.id);

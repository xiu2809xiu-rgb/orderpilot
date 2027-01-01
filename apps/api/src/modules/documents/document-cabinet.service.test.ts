import {
  DOCUMENT_STATUSES,
  type DocumentListQuery,
  type Role,
} from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import type { UserRepository } from "../../users/user.repository.js";
import type {
  CabinetFilter,
  DocumentCabinetRepository,
  PageCut,
} from "./document-cabinet.repository.js";
import { DocumentCabinetService } from "./document-cabinet.service.js";
import type { DocumentCloseRepository } from "./document-close.repository.js";
import type { DocumentActor, DocumentListRecord } from "./document-types.js";
import type { CabinetTerm } from "./domain/cabinet-search.js";
import type { CloseDocument } from "./domain/typed-numbers.js";

const ME = "0198f2c8-0000-7000-8000-0000000000aa";
const COLLEAGUE = "0198f2c8-0000-7000-8000-0000000000ab";
const SESSION = "0198f2c8-0000-7000-8000-0000000000bb";

const actorOf = (demo: boolean, role: Role = "SUPPORT"): DocumentActor => ({
  userId: ME,
  role,
  displayName: "Support",
  demo,
  sessionId: SESSION,
});

const PAGE = { page: 1, pageSize: 25 };

/** Document `n`, stored by me with an amount filed. */
const stored = (
  n: number,
  over: Partial<DocumentListRecord> = {},
): DocumentListRecord => ({
  id: `0198f2c8-0000-7000-8000-00000000000${String(n)}`,
  fileName: `document-${String(n)}.pdf`,
  byteSize: 1234,
  objectKey: "documents/2026/12/a.pdf",
  status: "NEEDS_REVIEW",
  createdAt: new Date("2026-12-17T04:00:00.000Z"),
  uploadedById: ME,
  filing: {
    docType: "CUSTOMER_PO",
    typeDecided: false,
    companyName: "Quillon Trading Pte Ltd",
    customerNo: null,
    poNo: "PO-4500123",
    documentNo: null,
    documentDate: "2026-12-16",
    amount: "12500.00",
    currency: "USD",
    valuesConfirmed: false,
    orderNo: null,
    orderLink: null,
  },
  ...over,
});

interface Stored {
  /** What holds the terms of a way, by the way's texts. Everything, when no term is asked. */
  readonly holding?: Readonly<Record<string, readonly DocumentListRecord[]>>;
  /** What comes close to the terms of a way, by the way's texts. */
  readonly closeTo?: Readonly<Record<string, readonly DocumentListRecord[]>>;
  /** What those came up by, and the numbers they hold. By their type or a part number, when it says nothing. */
  readonly closeBy?: Partial<CloseDocument>;
  readonly all?: readonly DocumentListRecord[];
  readonly total?: number;
  readonly parts?: Readonly<Record<string, readonly string[]>>;
  readonly storers?: readonly string[];
  readonly people?: Readonly<Record<string, Role>>;
}

const wayOf = (terms: readonly CabinetTerm[]) =>
  terms.map((term) => term.texts[0]).join(" + ");

/** The service over stand-ins that write down what they are asked, in order. */
function setup(given: Stored = {}) {
  const asked: string[] = [];
  const filters: CabinetFilter[] = [];
  const cuts: PageCut[] = [];
  const parts = () =>
    Promise.resolve(new Map(Object.entries(given.parts ?? {})));
  const repository = {
    page: (
      filter: CabinetFilter,
      terms: readonly CabinetTerm[],
      cut: PageCut,
    ) => {
      asked.push(`holds: ${wayOf(terms)}`);
      filters.push(filter);
      cuts.push(cut);
      const rows =
        terms.length === 0
          ? (given.all ?? [])
          : (given.holding?.[wayOf(terms)] ?? []);
      return Promise.resolve({ rows, total: given.total ?? rows.length });
    },
    pageAmong: (
      filter: CabinetFilter,
      ids: readonly string[],
      cut: PageCut,
    ) => {
      filters.push(filter);
      cuts.push(cut);
      const known = Object.values(given.closeTo ?? {}).flat();
      const rows = ids.flatMap(
        (id) => known.find((one) => one.id === id) ?? [],
      );
      return Promise.resolve({ rows, total: rows.length });
    },
    partsHolding: (ids: readonly string[], terms: readonly CabinetTerm[]) => {
      asked.push(`parts of ${String(ids.length)} holding: ${wayOf(terms)}`);
      return parts();
    },
    choices: (scope: string) => {
      asked.push(`choices of ${scope}`);
      return Promise.resolve({
        companies: ["Quillon Trading Pte Ltd"],
        poNumbers: ["PO-4500123"],
      });
    },
    storersOf: (scope: string) => {
      asked.push(`storers of ${scope}`);
      return Promise.resolve(given.storers ?? [ME]);
    },
    reach: (scope: Partial<CabinetFilter>) => {
      asked.push(`reach of ${JSON.stringify(scope)}`);
      return Promise.resolve({ documents: 3, reading: 1, typeOpen: 2 });
    },
  } as unknown as DocumentCabinetRepository;
  const close = {
    documentsCloseTo: (scope: string, terms: readonly CabinetTerm[]) => {
      asked.push(`close in ${scope}: ${wayOf(terms)}`);
      const rows = given.closeTo?.[wayOf(terms)] ?? [];
      const close = rows.map((row): CloseDocument => ({
        byNumber: [],
        poKey: null,
        documentNoKey: null,
        searchText: "",
        ...given.closeBy,
        id: row.id,
      }));
      return Promise.resolve(close);
    },
    partsCloseTo: (ids: readonly string[], terms: readonly CabinetTerm[]) => {
      asked.push(`parts of ${String(ids.length)} close to: ${wayOf(terms)}`);
      return parts();
    },
  } as unknown as DocumentCloseRepository;
  const people = given.people ?? { [ME]: "SUPPORT" };
  const users = {
    findRefsByIds: (ids: readonly string[]) =>
      Promise.resolve(
        ids.flatMap((id) => {
          const role = people[id];
          return role === undefined ? [] : [{ id, role }];
        }),
      ),
  } as unknown as UserRepository;
  return {
    service: new DocumentCabinetService(repository, close, users),
    asked,
    filters,
    cuts,
  };
}

const MINE = `user:${ME}`;

describe("how far a search reaches", () => {
  it("is asked of the caller's own scope, with what the caller narrows it by", async () => {
    const { service, asked } = setup();
    const reach = await service.reach(actorOf(true), { attestedOnly: true });
    expect(reach).toEqual({ documents: 3, reading: 1, typeOpen: 2 });
    await service.reach(actorOf(false));
    expect(asked).toEqual([
      `reach of {"dedupeScope":"family:${SESSION}","attestedOnly":true}`,
      `reach of {"dedupeScope":"${MINE}"}`,
    ]);
  });
});

describe("whose documents and which of them", () => {
  it("asks for the sign-in's own scope in a demo and the account's own otherwise", async () => {
    const { service, filters } = setup();
    await service.list(actorOf(true), PAGE);
    await service.list(actorOf(false), PAGE);
    expect(filters.map((filter) => filter.dedupeScope)).toEqual([
      `family:${SESSION}`,
      MINE,
    ]);
  });

  it("asks for the eleven listed statuses when no state is given, never DELETED", async () => {
    const { service, filters } = setup();
    await service.list(actorOf(false), PAGE);
    expect(filters[0]?.statuses).toHaveLength(DOCUMENT_STATUSES.length - 1);
    expect(filters[0]?.statuses).not.toContain("DELETED");
  });

  it("asks for READ, REFUSED, BLOCKED_BY_POLICY and UNSUPPORTED for unsupported", async () => {
    const { service, filters } = setup();
    await service.list(actorOf(false), { ...PAGE, state: "unsupported" });
    expect([...(filters[0]?.statuses ?? [])].sort()).toEqual([
      "BLOCKED_BY_POLICY",
      "READ",
      "REFUSED",
      "UNSUPPORTED",
    ]);
  });

  it("passes the page through and returns it with the repository's total", async () => {
    const { service, cuts } = setup({ all: [stored(1)], total: 41 });
    const list = await service.list(actorOf(false), { page: 3, pageSize: 10 });
    expect(cuts[0]).toMatchObject({ page: 3, pageSize: 10 });
    expect(list.data.map((row) => row.name)).toEqual(["document-1.pdf"]);
    expect(list.meta).toEqual({
      page: 3,
      pageSize: 10,
      total: 41,
      close: false,
    });
  });

  it("passes every filter through, the PO number as the key it is filed under", async () => {
    const { service, filters } = setup();
    const query: DocumentListQuery = {
      ...PAGE,
      type: "CUSTOMER_PO",
      company: "Quillon Trading Pte Ltd",
      poNo: "po 4500123",
      documentDateFrom: "2026-12-01",
      documentDateTo: "2026-12-31",
    };
    await service.list(actorOf(false), query);
    expect(filters[0]).toMatchObject({
      type: "CUSTOMER_PO",
      company: "Quillon Trading Pte Ltd",
      poKey: "po4500123",
      documentDateFrom: "2026-12-01",
      documentDateTo: "2026-12-31",
      storedByIds: undefined,
    });
  });

  it("turns a role into the accounts of that role which stored something here, and into none when nobody did", async () => {
    const { service, filters } = setup({
      storers: [ME, COLLEAGUE],
      people: { [ME]: "SUPPORT", [COLLEAGUE]: "FINANCE" },
    });
    await service.list(actorOf(false), { ...PAGE, storedBy: "FINANCE" });
    await service.list(actorOf(false), { ...PAGE, storedBy: "LOGISTICS" });
    expect(filters.map((filter) => filter.storedByIds)).toEqual([
      [COLLEAGUE],
      [],
    ]);
  });
});

describe("the search", () => {
  const search = (typed: string) => ({ ...PAGE, search: typed });

  it("asks for nothing by word when nothing was typed", async () => {
    const { service, asked } = setup({ all: [stored(1)] });
    const list = await service.list(actorOf(false), PAGE);
    expect(asked).toEqual(["holds: "]);
    expect(list.data[0]?.foundParts).toEqual([]);
  });

  it("stops at the first way that finds something, and says that it holds what was typed", async () => {
    const { service, asked } = setup({
      holding: { "quillon trading": [stored(1)] },
    });
    const list = await service.list(actorOf(false), search("Quillon Trading"));
    expect(asked).toEqual([
      "holds: quillon trading",
      "parts of 1 holding: quillon trading",
    ]);
    expect(list.meta).toMatchObject({ total: 1, close: false });
  });

  it("looks for the words one by one only when nothing holds them in one piece", async () => {
    const { service, asked } = setup({
      holding: { "trading + quillon": [stored(1), stored(2)] },
    });
    const list = await service.list(actorOf(false), search("Trading Quillon"));
    expect(asked).toEqual([
      "holds: trading quillon",
      "holds: trading + quillon",
      "parts of 2 holding: trading + quillon",
    ]);
    expect(list.meta).toMatchObject({ total: 2, close: false });
  });

  it("asks for what comes close only when nothing holds it in any way, word by word, in the caller's own scope, and says so", async () => {
    const { service, asked } = setup({
      closeTo: { "quilon + tradng": [stored(1)] },
    });
    const list = await service.list(actorOf(false), search("Quilon Tradng"));
    expect(asked).toEqual([
      "holds: quilon tradng",
      "holds: quilon + tradng",
      `close in ${MINE}: quilon + tradng`,
      "parts of 1 close to: quilon + tradng",
    ]);
    expect(list.data.map((row) => row.name)).toEqual(["document-1.pdf"]);
    expect(list.meta).toMatchObject({ total: 1, close: true });
  });

  it("asks what comes close to it in one piece when not every word does, as in a number typed with blanks", async () => {
    const { service, asked } = setup({
      closeTo: { "hx mk 750d": [stored(1)] },
    });
    const list = await service.list(actorOf(false), search("HX MK 750D"));
    expect(asked.slice(2)).toEqual([
      `close in ${MINE}: hx + mk + 750d`,
      `close in ${MINE}: hx mk 750d`,
      "parts of 1 close to: hx mk 750d",
    ]);
    expect(list.meta).toMatchObject({ total: 1, close: true });
  });

  it("does not take for close what holds another number that only begins alike", async () => {
    const closeTo = { "po-bd-4999": [stored(1)], "po-bd-3480": [stored(1)] };
    const closeBy = { byNumber: [0], poKey: "pobd4380" };
    const { service, asked } = setup({ closeTo, closeBy });
    const other = await service.list(actorOf(false), search("PO-BD-4999"));
    expect(other).toMatchObject({ data: [], meta: { total: 0, close: false } });
    expect(asked).toHaveLength(2);
    const swapped = await service.list(actorOf(false), search("PO-BD-3480"));
    expect(swapped.data.map((row) => row.name)).toEqual(["document-1.pdf"]);
    expect(swapped.meta).toMatchObject({ total: 1, close: true });
  });

  it("keeps the filters and the page for what comes close", async () => {
    const { service, filters, cuts } = setup({
      closeTo: { quilon: [stored(1)] },
    });
    await service.list(actorOf(false), {
      page: 2,
      pageSize: 10,
      search: "quilon",
      type: "CUSTOMER_PO",
    });
    expect(filters.map((filter) => filter.type)).toEqual([
      "CUSTOMER_PO",
      "CUSTOMER_PO",
    ]);
    expect(cuts.at(-1)).toMatchObject({ page: 2, pageSize: 10 });
  });

  it("keeps to what was stated to be synthetic for a caller that asks for it, in every way it looks, and never by itself", async () => {
    const { service, filters } = setup({ closeTo: { quilon: [stored(1)] } });
    await service.list(actorOf(false), search("quilon"), {
      attestedOnly: true,
    });
    // Once for what holds the word, and once among what comes close to it.
    expect(filters.map((filter) => filter.attestedOnly)).toEqual([true, true]);
    await service.list(actorOf(false), PAGE);
    expect(filters.at(-1)?.attestedOnly).toBeUndefined();
  });

  it("says nothing of coming close when not even that finds anything", async () => {
    const { service } = setup();
    const list = await service.list(actorOf(false), search("zebra"));
    expect(list).toEqual({
      data: [],
      meta: { ...PAGE, total: 0, close: false },
    });
  });

  it("goes by the total and not by the rows, so a page past the end is found in the same way as the first", async () => {
    const { service, asked } = setup({ total: 30 });
    const list = await service.list(actorOf(false), {
      ...search("quillon trading"),
      page: 9,
    });
    expect(asked).toEqual([
      "holds: quillon trading",
      "parts of 0 holding: quillon trading",
    ]);
    expect(list.meta).toMatchObject({ total: 30, close: false });
  });

  it("names three part numbers at most on the row they belong to", async () => {
    const [one, two] = [stored(1), stored(2)];
    const { service } = setup({
      holding: { "750": [one, two] },
      parts: { [one.id]: ["HX-750A", "HX-750B", "HX-750C", "HX-750D"] },
    });
    const list = await service.list(actorOf(false), search("750"));
    expect(list.data.map((row) => row.foundParts)).toEqual([
      ["HX-750A", "HX-750B", "HX-750C"],
      [],
    ]);
  });
});

describe("what a row says of people and money", () => {
  it("says the role of the person who stored it, from their account and never from the person asking", async () => {
    const { service } = setup({
      all: [stored(1), stored(2, { uploadedById: COLLEAGUE })],
      people: { [ME]: "SUPPORT", [COLLEAGUE]: "FINANCE" },
    });
    const list = await service.list(actorOf(false, "WAREHOUSE"), PAGE);
    expect(list.data.map((row) => row.storedBy)).toEqual([
      "SUPPORT",
      "FINANCE",
    ]);
  });

  it("says nobody when the account is gone", async () => {
    const { service } = setup({ all: [stored(1)], people: {} });
    const list = await service.list(actorOf(false), PAGE);
    expect(list.data[0]?.storedBy).toBeNull();
  });

  it("masks the amount for the role that asks", async () => {
    const { service } = setup({ all: [stored(1)] });
    const seen = await service.list(actorOf(false, "SUPPORT"), PAGE);
    const hidden = await service.list(actorOf(false, "WAREHOUSE"), PAGE);
    expect(seen.data[0]?.amount?.value).toBe("12500.00");
    expect(hidden.data[0]?.amount).toMatchObject({ masked: true, value: null });
  });
});

describe("what the filters offer", () => {
  it("offers the caller's own companies and PO numbers, and each role once", async () => {
    const third = "0198f2c8-0000-7000-8000-0000000000ac";
    const { service, asked } = setup({
      storers: [ME, COLLEAGUE, third],
      people: { [ME]: "SUPPORT", [COLLEAGUE]: "FINANCE", [third]: "SUPPORT" },
    });
    expect(await service.choices(actorOf(false))).toEqual({
      companies: ["Quillon Trading Pte Ltd"],
      poNumbers: ["PO-4500123"],
      storedBy: ["FINANCE", "SUPPORT"],
    });
    expect(asked.sort()).toEqual([`choices of ${MINE}`, `storers of ${MINE}`]);
  });
});

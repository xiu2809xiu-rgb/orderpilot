import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { singaporeMonth } from "../../src/common/period.js";
import { Database } from "../../src/database/database.js";
import type { Prisma } from "../../src/generated/prisma/client.js";
import {
  DocumentPackRepository,
  type LooseWhere,
  type PackRow,
} from "../../src/modules/documents/document-pack.repository.js";
import { dedupeScopeOf } from "../../src/modules/documents/domain/document-scope.js";
import { makeDocument } from "../support/document-filing-fixtures.js";
import { resetTestData } from "../support/reset.js";
import { createTestContext, type TestContext } from "../support/test-app.js";

// Which stored documents an audit pack finds (ADR 0131). Each test files its
// papers under orders, numbers and people of its own, so none sees another's.

/** A stored document, by how a pack finds it. */
interface Paper {
  /** For a test of an order that must not hang on chance. */
  readonly id?: string;
  readonly name: string;
  readonly scope: string;
  readonly orderNo?: string;
  readonly customerNo?: string;
  readonly vendorNo?: string;
  readonly cameIn?: string;
  /** Not kept as a paper: it was deleted, or its file was refused. */
  readonly gone?: "DELETED" | "REFUSED";
  /** Not read yet, so nothing is filed about it. */
  readonly unfiled?: boolean;
}

const staff = () => ({
  userId: randomUUID(),
  demo: false,
  sessionId: randomUUID(),
});
const visitor = () => ({ ...staff(), demo: true });
/** No pack holds such a document, nor says that there was one. */
const GONE = ["DELETED", "REFUSED"] as const;

let numbers = 0;
/** A number that no other test uses. */
const fresh = (letter: string) => {
  numbers += 1;
  return `${letter}-PACK-${String(numbers)}`;
};

describe("the stored papers of an audit pack", () => {
  let t: TestContext;
  /** The name each document was stored under, by its id. */
  const nameOf = new Map<string, string>();

  async function store(paper: Paper): Promise<string> {
    const { client } = t.app.get(Database);
    const { name, scope, orderNo, customerNo, vendorNo } = paper;
    const id = await makeDocument(client, `${name}-${randomUUID()}`, {
      dedupeScope: scope,
      ...(paper.id === undefined ? {} : { id: paper.id }),
      ...(paper.gone === undefined ? {} : { status: paper.gone }),
    });
    nameOf.set(id, name);
    if (paper.cameIn !== undefined) {
      const createdAt = new Date(paper.cameIn);
      await client.document.update({ where: { id }, data: { createdAt } });
    }
    if (paper.unfiled !== true) {
      const filing: Prisma.DocumentFilingUncheckedCreateInput = {
        documentId: id,
        docType: "OTHER",
        storedById: randomUUID(),
        dedupeScope: scope,
        searchText: name,
        customerNo: customerNo ?? null,
        ...(orderNo === undefined
          ? {}
          : { orderNo, orderLinkKind: "ATTACHED" }),
      };
      await client.documentFiling.create({ data: filing });
    }
    if (vendorNo !== undefined) {
      await client.documentPayee.create({
        data: {
          documentId: id,
          issuer: "VENDOR",
          vendorNo,
          vendorName: "Quenby Origin Works",
          ways: {},
          sealed: {},
          decidedById: randomUUID(),
          decidedAt: new Date(),
        },
      });
    }
    return id;
  }

  const papers = () => t.app.get(DocumentPackRepository);
  const named = (rows: readonly PackRow[]) =>
    rows.map(({ id }) => nameOf.get(id));

  beforeAll(async () => {
    await resetTestData({ seed: false });
    t = await createTestContext();
  });
  afterAll(async () => {
    await t.close();
    await resetTestData();
  });

  describe("of orders", () => {
    it("are all that hang on them, whoever stored them, oldest first", async () => {
      const orderNo = fresh("SO");
      const other = fresh("SO");
      const on = { orderNo, cameIn: "2026-12-03T02:00:00Z" };
      const idOf = (last: number) =>
        `00000000-0000-4000-8000-00000000000${String(last)}`;
      await store({
        ...on,
        id: idOf(1),
        name: "a visitor's, a day later",
        scope: dedupeScopeOf(visitor()),
        cameIn: "2026-12-04T02:00:00Z",
      });
      // Two that came in at one moment stand by their ids.
      for (const last of [3, 2]) {
        const name = `staff's ${String(last)}`;
        const scope = dedupeScopeOf(staff());
        await store({ ...on, id: idOf(last), name, scope });
      }
      for (const gone of GONE) {
        await store({ ...on, name: gone, scope: dedupeScopeOf(staff()), gone });
      }
      await store({
        name: "of another order",
        scope: dedupeScopeOf(staff()),
        orderNo: other,
      });
      expect(named(await papers().ofOrders([orderNo]))).toEqual([
        "staff's 2",
        "staff's 3",
        "a visitor's, a day later",
      ]);
      expect(await papers().ofOrders([])).toEqual([]);
    });
  });

  describe("that hang on none of the pack's orders", () => {
    const looseOf = async (
      actor: ReturnType<typeof staff>,
      where: LooseWhere,
      orderNos: readonly string[] = [],
    ) => named(await papers().loose(actor, where, orderNos)).sort();

    it("are those of no order and those of another one, and never those of the pack", async () => {
      const me = staff();
      const scope = dedupeScopeOf(me);
      const customerNo = fresh("C");
      const [packed, another] = [fresh("SO"), fresh("SO")];
      await store({ name: "of no order", scope, customerNo });
      await store({ name: "of another", scope, customerNo, orderNo: another });
      await store({ name: "of the pack", scope, customerNo, orderNo: packed });
      await store({ name: "of another customer", scope, customerNo: "C-X" });
      for (const gone of GONE) {
        await store({ name: gone, scope, customerNo, gone });
      }
      expect(await looseOf(me, { customerNo }, [packed])).toEqual([
        "of another",
        "of no order",
      ]);
      expect(await looseOf(me, { customerNo })).toHaveLength(3);
    });

    it("are any colleague's for staff, and for a visitor only their own", async () => {
      const [me, colleague, guest, other] = [
        staff(),
        staff(),
        visitor(),
        visitor(),
      ];
      const customerNo = fresh("C");
      for (const [name, by] of [
        ["mine", me],
        ["a colleague's", colleague],
        ["the guest's", guest],
        ["another guest's", other],
      ] as const) {
        await store({ name, scope: dedupeScopeOf(by), customerNo });
      }
      expect(await looseOf(me, { customerNo })).toEqual([
        "a colleague's",
        "mine",
      ]);
      expect(await looseOf(guest, { customerNo })).toEqual(["the guest's"]);
    });

    it("are a vendor's by the number a person named, filed or not", async () => {
      const me = staff();
      const scope = dedupeScopeOf(me);
      const vendorNo = fresh("V");
      await store({ name: "named", scope, vendorNo });
      await store({ name: "not filed", scope, vendorNo, unfiled: true });
      await store({ name: "of another", scope, vendorNo: fresh("V") });
      expect(await looseOf(me, { vendorNo })).toEqual(["named", "not filed"]);
    });

    it("are a month's from its first moment in Singapore to its last, read or not", async () => {
      const me = visitor();
      const scope = dedupeScopeOf(me);
      for (const [name, cameIn] of [
        ["just before", "2026-10-31T15:59:59.999Z"],
        ["the first", "2026-10-31T16:00:00.000Z"],
        ["the last", "2026-11-30T15:59:59.999Z"],
        ["just after", "2026-11-30T16:00:00.000Z"],
      ] as const) {
        await store({ name, scope, cameIn, unfiled: name === "the first" });
      }
      const cameIn = singaporeMonth("2026-11");
      expect(await looseOf(me, { cameIn })).toEqual(["the first", "the last"]);
    });
  });

  describe("name the orders of a month", () => {
    it("once each, by the day a paper of theirs came in", async () => {
      const scope = dedupeScopeOf(staff());
      const [inside, also] = [fresh("SO"), fresh("SO")];
      const [before, dropped] = [fresh("SO"), fresh("SO")];
      const paper = { name: "a paper", scope };
      await store({
        ...paper,
        orderNo: inside,
        cameIn: "2025-03-05T02:00:00Z",
      });
      await store({
        ...paper,
        orderNo: inside,
        cameIn: "2025-03-06T02:00:00Z",
      });
      await store({
        ...paper,
        orderNo: also,
        cameIn: "2025-03-31T15:59:59Z",
      });
      await store({
        ...paper,
        orderNo: before,
        cameIn: "2025-02-28T02:00:00Z",
      });
      for (const gone of GONE) {
        await store({
          ...paper,
          orderNo: dropped,
          cameIn: "2025-03-05T02:00:00Z",
          gone,
        });
      }
      await store({ ...paper, cameIn: "2025-03-07T02:00:00Z" });
      const found = await papers().ordersWithPapers(singaporeMonth("2025-03"));
      expect(found.toSorted()).toEqual([inside, also].toSorted());
    });
  });
});

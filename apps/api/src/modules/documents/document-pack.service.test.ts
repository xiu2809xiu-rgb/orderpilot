import { createHash } from "node:crypto";
import { Logger } from "@nestjs/common";
import type { ClassifiedDocumentType, Role } from "@orderpilot/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { UserRepository } from "../../users/user.repository.js";
import type {
  DocumentPackRepository,
  PackRow,
} from "./document-pack.repository.js";
import { DocumentPackService } from "./document-pack.service.js";
import type { DocumentStore } from "./document-store.js";
import type { DocumentActor } from "./document-types.js";

const ME = "0198f2c8-0000-7000-8000-0000000000aa";
const COLLEAGUE = "0198f2c8-0000-7000-8000-0000000000ab";
const SESSION = "0198f2c8-0000-7000-8000-0000000000bb";
const VISITOR = "0198f2c8-0000-7000-8000-0000000000bc";
const ORDER = "SO-20261203-0001";

const CAME_IN = new Date("2026-12-03T02:00:00.000Z");
const TYPED_AT = new Date("2026-12-03T03:00:00.000Z");
const CONFIRMED_AT = new Date("2026-12-03T04:00:00.000Z");

const PEOPLE = [
  { id: ME, displayName: "Mei Tan", email: "", role: "SUPPORT" as Role },
  {
    id: COLLEAGUE,
    displayName: "Grace Ong",
    email: "",
    role: "FINANCE" as Role,
  },
];

const actorOf = (role: Role, demo = false): DocumentActor => ({
  userId: ME,
  role,
  displayName: "Mei Tan",
  demo,
  sessionId: SESSION,
});

const mine = `user:${ME}`;
const colleagues = `user:${COLLEAGUE}`;

/** A customer's PO that I stored and confirmed and made the order from. */
function row(over: Partial<PackRow> = {}): PackRow {
  return {
    id: "0198f2c8-0000-7000-8000-000000000001",
    objectKey: "documents/2026/12/a.pdf",
    sha256: "f".repeat(64),
    byteSize: 1234,
    status: "CONFIRMED",
    createdAt: CAME_IN,
    dedupeScope: mine,
    pageCount: 2,
    objectDeletedAt: null,
    confirmedAt: CONFIRMED_AT,
    confirmedById: ME,
    classification: { decidedAt: TYPED_AT, decidedById: COLLEAGUE },
    payee: null,
    // As it is filed: a customer's PO has no number of its own beside the PO's.
    filing: {
      docType: "CUSTOMER_PO",
      documentNo: null,
      poNo: "PO-4500123",
      orderNo: ORDER,
    },
    ...over,
  };
}

const filedAs = (
  docType: ClassifiedDocumentType,
  orderNo: string | null = ORDER,
): PackRow["filing"] => ({
  docType,
  documentNo: "DOC-7",
  poNo: "PO-4500123",
  orderNo,
});

function serviceOf(rows: readonly PackRow[] = [], bytes?: Uint8Array | null) {
  const ofOrders = vi.fn(() => Promise.resolve(rows));
  const loose = vi.fn(() => Promise.resolve(rows));
  const findRefsByIds = vi.fn((ids: readonly string[]) =>
    Promise.resolve(PEOPLE.filter(({ id }) => ids.includes(id))),
  );
  const read = vi.fn(() => Promise.resolve(bytes ?? null));
  const service = new DocumentPackService(
    { ofOrders, loose } as unknown as DocumentPackRepository,
    { read } as unknown as DocumentStore,
    { findRefsByIds } as unknown as UserRepository,
  );
  return { service, ofOrders, loose, findRefsByIds, read };
}

/** What a pack of this role says of one stored paper. */
async function described(
  over: Partial<PackRow> = {},
  actor: DocumentActor = actorOf("SUPPORT"),
) {
  const { service } = serviceOf([row(over)]);
  const [paper] = await service.ofOrders(actor, [ORDER]);
  if (paper === undefined) throw new Error("No paper came back.");
  return paper;
}

const fileOf = async (over: Partial<PackRow>, actor?: DocumentActor) =>
  (await described(over, actor)).file;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a stored paper", () => {
  it("says what it is, when it came in, who confirmed it, and where its file lies", async () => {
    expect(await described()).toEqual({
      id: row().id,
      orderNo: ORDER,
      cameIn: CAME_IN,
      type: "CUSTOMER_PO",
      number: "PO-4500123",
      checked: { by: "Mei Tan, Support", at: CONFIRMED_AT, typeOnly: false },
      file: {
        kind: "pdf",
        byteSize: 1234,
        objectKey: "documents/2026/12/a.pdf",
        sha256: "f".repeat(64),
      },
    });
  });

  it("was checked for its kind only while nobody has confirmed it", async () => {
    const paper = await described({
      status: "NEEDS_REVIEW",
      confirmedAt: null,
      confirmedById: null,
    });
    expect(paper.checked).toEqual({
      by: "Grace Ong, Finance",
      at: TYPED_AT,
      typeOnly: true,
    });
  });

  it("was checked by nobody when only the AI has said what it is", async () => {
    const read = { status: "NEEDS_REVIEW", confirmedAt: null } as const;
    const byModel = { decidedAt: null, decidedById: null };
    for (const classification of [byModel, null]) {
      const paper = await described({
        ...read,
        confirmedById: null,
        classification,
      });
      expect(paper.checked).toBeNull();
    }
  });

  it("still says that it was checked when the person is no longer known", async () => {
    const paper = await described({ confirmedById: VISITOR });
    expect(paper.checked).toMatchObject({
      by: "Somebody no longer known",
      typeOnly: false,
    });
  });

  it("is of no kind and has no number while it is not filed", async () => {
    expect(await described({ filing: null })).toMatchObject({
      orderNo: null,
      type: null,
      number: null,
    });
  });

  it("asks for each person once, and for nobody of a paper it says nothing about", async () => {
    const { service, findRefsByIds } = serviceOf([
      row(),
      row({ id: "2" }),
      row({
        id: "3",
        dedupeScope: `family:${VISITOR}`,
        confirmedById: COLLEAGUE,
      }),
    ]);
    await service.ofOrders(actorOf("SUPPORT"), [ORDER]);
    expect(findRefsByIds.mock.calls).toEqual([[[ME]]]);
  });
});

describe("a paper of another sign-in on an order of the pack", () => {
  const says = {
    id: row().id,
    orderNo: ORDER,
    cameIn: CAME_IN,
    type: null,
    number: null,
    checked: null,
    file: { leftOut: "OTHER_SIGN_IN" },
  };

  it("says nothing but the day it came in, to a visitor and to staff", async () => {
    const visitor = actorOf("SUPPORT", true);
    const another = { dedupeScope: `family:${VISITOR}` };
    expect(await described(another, visitor)).toEqual(says);
    expect(await described({ dedupeScope: mine }, visitor)).toEqual(says);
    expect(await described(another, actorOf("FINANCE"))).toEqual(says);
  });

  it("is the visitor's own when it came from this very sign-in", async () => {
    const own = await described(
      { dedupeScope: `family:${SESSION}` },
      actorOf("SUPPORT", true),
    );
    expect(own.file).toMatchObject({ kind: "pdf" });
  });
});

describe("whose file goes in", () => {
  it("is a colleague's too, for staff", async () => {
    expect(await fileOf({ dedupeScope: colleagues })).toMatchObject({
      kind: "pdf",
    });
  });

  it("is nobody's for a role that sees no prices", async () => {
    for (const role of ["WAREHOUSE", "LOGISTICS"] as const) {
      expect(await fileOf({}, actorOf(role))).toEqual({ leftOut: "PRICES" });
    }
  });

  it("is only one whose pages were counted and that is still kept, as when it is opened alone", async () => {
    const unread = { leftOut: "NOT_READ" };
    expect(await fileOf({ pageCount: null })).toEqual(unread);
    expect(await fileOf({ status: "READING" })).toEqual(unread);
    expect(await fileOf({ objectDeletedAt: CAME_IN })).toEqual(unread);
    expect(await fileOf({ objectKey: "documents/2026/12/a.exe" })).toEqual(
      unread,
    );
    // Read, and nobody has looked at it yet.
    expect(
      await fileOf({
        status: "NEEDS_REVIEW",
        confirmedAt: null,
        confirmedById: null,
        classification: null,
      }),
    ).toMatchObject({ kind: "pdf" });
  });
});

describe("a colleague's paper that may show a vendor's bank account", () => {
  const held = { leftOut: "BANK_DETAILS" };
  const vendors: Partial<PackRow> = {
    dedupeScope: colleagues,
    filing: filedAs("PROFORMA_INVOICE"),
    payee: { issuer: "VENDOR" },
  };

  it("goes to Finance, who sees that account, and not to Support", async () => {
    expect(await fileOf(vendors)).toEqual(held);
    expect(await fileOf(vendors, actorOf("FINANCE"))).toMatchObject({
      kind: "pdf",
    });
  });

  it("goes to the person who uploaded it", async () => {
    expect(await fileOf({ ...vendors, dedupeScope: mine })).toMatchObject({
      kind: "pdf",
    });
  });

  it("is a proforma invoice of which nobody has said whose it is, and is not ours", async () => {
    expect(await fileOf({ ...vendors, payee: null })).toEqual(held);
    expect(
      await fileOf({ ...vendors, payee: { issuer: "OWN" } }),
    ).toMatchObject({ kind: "pdf" });
  });

  it("is one whose kind nobody has settled, whatever the AI took it for", async () => {
    const byModel: Partial<PackRow> = {
      dedupeScope: colleagues,
      status: "NEEDS_REVIEW",
      confirmedAt: null,
      confirmedById: null,
      classification: null,
    };
    expect(await fileOf(byModel)).toEqual(held);
    // The kind is enough: somebody looked at the page and said a PO it is.
    expect(
      await fileOf({
        ...byModel,
        classification: { decidedAt: TYPED_AT, decidedById: COLLEAGUE },
      }),
    ).toMatchObject({ kind: "pdf" });
  });

  it("is an invoice that hangs on no order, and not one on an order", async () => {
    const invoice = (orderNo: string | null) => ({
      dedupeScope: colleagues,
      filing: filedAs("SALES_INVOICE", orderNo),
    });
    expect(await fileOf(invoice(null))).toEqual(held);
    expect(await fileOf(invoice(ORDER))).toMatchObject({ kind: "pdf" });
  });

  it("is one that somebody could only call another document, on an order too", async () => {
    for (const orderNo of [null, ORDER]) {
      const other = {
        dedupeScope: colleagues,
        filing: filedAs("OTHER", orderNo),
      };
      expect(await fileOf(other)).toEqual(held);
      expect(await fileOf(other, actorOf("FINANCE"))).toMatchObject({
        kind: "pdf",
      });
    }
  });

  it("is still named, with who checked it", async () => {
    expect(await described(vendors)).toMatchObject({
      type: "PROFORMA_INVOICE",
      number: "DOC-7",
      checked: { by: "Mei Tan, Support" },
    });
  });
});

describe("the papers that hang on no order of the pack", () => {
  it("are asked for with the caller, the condition and the pack's orders", async () => {
    const { service, loose } = serviceOf([row({ filing: null })]);
    const actor = actorOf("SUPPORT");
    const papers = await service.loose(actor, { vendorNo: "V-0003" }, [ORDER]);
    expect(loose).toHaveBeenCalledWith(actor, { vendorNo: "V-0003" }, [ORDER]);
    expect(papers).toHaveLength(1);
  });
});

describe("the bytes of a file", () => {
  const bytes = new TextEncoder().encode("%PDF-1.7 made up");
  const file = {
    kind: "pdf" as const,
    byteSize: bytes.byteLength,
    objectKey: "documents/2026/12/a.pdf",
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };

  it("are the ones that came in", async () => {
    const { service, read } = serviceOf([], bytes);
    expect(await service.read({ id: "a", file }, "trace")).toEqual(bytes);
    expect(read).toHaveBeenCalledWith(file.objectKey);
  });

  it("are refused when they are gone or are others, and the log says which paper", async () => {
    const log = vi
      .spyOn(Logger.prototype, "error")
      .mockImplementation(() => undefined);
    const others = new TextEncoder().encode("%PDF-1.7 changed");
    const said: unknown[] = [];
    for (const stored of [null, others]) {
      const { service } = serviceOf([], stored);
      expect(await service.read({ id: "a", file }, "trace")).toBeNull();
      said.push(log.mock.lastCall?.[0]);
    }
    expect(said).toEqual([
      { traceId: "trace", documentId: "a", errorName: "MissingDocumentObject" },
      { traceId: "trace", documentId: "a", errorName: "DocumentObjectChanged" },
    ]);
  });
});

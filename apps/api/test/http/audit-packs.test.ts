import { createHash, randomUUID } from "node:crypto";
import {
  request as httpRequest,
  type IncomingMessage,
  type Server,
} from "node:http";
import type { AddressInfo } from "node:net";
import {
  getStorageToken,
  ThrottlerStorageService,
  type ThrottlerStorage,
} from "@nestjs/throttler";
import {
  DEFAULT_ROLE_PERMISSIONS,
  HEADERS,
  ROLES,
  auditPackContentsResponseSchema,
  errorEnvelopeSchema,
  orderAttachmentsPath,
  type AuditPackScope,
  type Permission,
  type Role,
} from "@orderpilot/shared";
import { syntheticDataset } from "@orderpilot/synthetic-data";
import type request from "supertest";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { AuditService } from "../../src/audit/audit.service.js";
import { RolePermissionRepository } from "../../src/auth/role-permission.repository.js";
import { Database } from "../../src/database/database.js";
import { SamplePapers } from "../../src/modules/audit-packs/sample-papers.js";
import {
  filesIn,
  linesOn,
} from "../../src/modules/audit-packs/testing/pack-reading.contract.js";
import { DocumentFilingService } from "../../src/modules/documents/document-filing.service.js";
import { ObjectStorage } from "../../src/storage/object-storage.js";
import {
  API,
  auditEvents,
  call,
  demoSignIn,
  emailForRole,
  passwordSignIn,
  type Browser,
} from "../support/auth.js";
import {
  makePdf,
  postDocument,
  prismaOf,
  rawHeaderValues,
} from "../support/documents.js";
import {
  enteredOrders,
  type EnteredOrders,
} from "../support/entered-orders.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

// Synthetic data only. What an audit pack holds, for whom, and the one row of
// the trail that each leaves (P-94, ADR 0131).

const PACKS = `${API}/audit-packs`;
const INDEX = "Index.pdf";
/** What the reader leaves on a document whose pages it has counted. */
const READ = {
  status: "READ",
  pageCount: 1,
  segmentCount: 2,
  charCount: 30,
  hiddenCount: 0,
} as const;
const ASKED = ["orders.read", "documents.read", "workflows.read"] as const;

const order = (value: string): AuditPackScope => ({ kind: "order", value });

describe("audit packs", () => {
  let t: TestApp;
  let orders: EnteredOrders;
  let support: Browser;
  /** The app's own limiter, with nothing counted yet at the start of each test. */
  let limiter: ThrottlerStorage;
  const dataset = syntheticDataset();

  beforeAll(async () => {
    await resetTestData();
    limiter = new ThrottlerStorageService();
    t = await createTestApp(
      { DOCUMENT_UPLOADS_PER_HOUR: "500", DOCUMENT_UPLOADS_PER_DAY: "5000" },
      [],
      (builder) =>
        builder.overrideProvider(getStorageToken()).useValue({
          increment: (...hit: Parameters<ThrottlerStorage["increment"]>) =>
            limiter.increment(...hit),
        }),
    );
    orders = await enteredOrders(t);
    support = await demoSignIn(t, "SUPPORT");
  }, 60_000);
  beforeEach(() => {
    limiter = new ThrottlerStorageService();
  });
  afterAll(async () => {
    await t.close();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ---- asking ----------------------------------------------------------------

  const askContents = (b: Browser | null, { kind, value }: AuditPackScope) =>
    call(
      t,
      b,
      "get",
      `${PACKS}/contents?${String(new URLSearchParams({ kind, value }))}`,
    );

  async function contentsOf(b: Browser, scope: AuditPackScope) {
    const res = await askContents(b, scope);
    expect(res.status, res.text).toBe(200);
    return auditPackContentsResponseSchema.parse(res.body).data;
  }

  /** The answer's own bytes, whatever they are. */
  const askPack = (
    b: Browser | null,
    scope: object,
    csrf: boolean | string = true,
  ) =>
    call(t, b, "post", PACKS, { csrf, body: scope })
      .buffer(true)
      .parse((res, done) => {
        const pieces: Buffer[] = [];
        res.on("data", (piece: Buffer) => pieces.push(piece));
        res.on("end", () => {
          done(null, Buffer.concat(pieces));
        });
      });

  async function packOf(b: Browser, scope: AuditPackScope) {
    const res = await askPack(b, scope);
    const bytes = res.body as Buffer;
    expect(res.status, bytes.toString("utf8").slice(0, 300)).toBe(200);
    const files = filesIn(bytes);
    const index = files.get(INDEX);
    if (index === undefined) throw new Error("The pack has no index.");
    return { res, bytes, files, index: (await linesOn(index)).flat() };
  }

  const errorOf = (res: request.Response) =>
    errorEnvelopeSchema.parse(
      Buffer.isBuffer(res.body)
        ? JSON.parse(res.body.toString("utf8"))
        : res.body,
    ).error;

  const rowsOf = async (action: string) =>
    (await auditEvents(t)).filter((event) => event.action === action);

  /** A sample order that has been invoiced, so it has every paper that can be drawn. */
  function invoicedSample() {
    const found = dataset.orders.find(({ documents }) =>
      documents.some(
        ({ type, status }) => type === "SALES_INVOICE" && status !== "expected",
      ),
    );
    if (found === undefined) throw new Error("no sample order is invoiced");
    return found;
  }

  const matrix = () => t.app.get(RolePermissionRepository, { strict: false });
  /** What the role is given or loses for one test, and has back after it. */
  async function whileGranted(
    role: Role,
    permission: Permission,
    granted: boolean,
    check: () => Promise<void>,
  ) {
    const [now, after] = granted
      ? (["grant", "revoke"] as const)
      : (["revoke", "grant"] as const);
    await matrix()[now](role, permission);
    try {
      await check();
    } finally {
      await matrix()[after](role, permission);
    }
  }

  // ---- stored papers -----------------------------------------------------------

  let papers = 0;
  /** A read document of a person's with its file in the store. Gives its bytes. */
  async function store(
    by: { readonly dedupeScope: string; readonly uploadedById: string },
    over: {
      readonly orderNo?: string;
      readonly cameIn?: string;
      readonly vendorNo?: string;
      /** No file is put into the store. */
      readonly lost?: boolean;
    } = {},
  ): Promise<Buffer> {
    papers += 1;
    const id = randomUUID();
    const bytes = makePdf(`a paper of a pack ${String(papers)}`);
    const objectKey = `documents/2026/12/${id}.pdf`;
    if (over.lost !== true) {
      const options = { contentType: "application/pdf" };
      await t.app.get(ObjectStorage).put(objectKey, bytes, options);
    }
    await prismaOf(t).document.create({
      data: {
        ...READ,
        ...by,
        id,
        fileName: `private-name-${String(papers)}.pdf`,
        byteSize: bytes.byteLength,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        objectKey,
        attested: false,
        orderNo: over.orderNo ?? null,
        ...(over.cameIn === undefined
          ? {}
          : { createdAt: new Date(over.cameIn) }),
        ...(over.vendorNo === undefined
          ? {}
          : {
              payee: {
                create: {
                  issuer: "VENDOR",
                  vendorNo: over.vendorNo,
                  vendorName: "A vendor",
                  ways: {},
                  sealed: {},
                  decidedById: by.uploadedById,
                  decidedAt: new Date(),
                },
              },
            }),
      },
    });
    const filings = t.app.get(DocumentFilingService);
    await t.app.get(Database).transaction(() => filings.refresh(id));
    return bytes;
  }

  /** What the documents of a password sign-in are stored under. */
  const staffScope = (b: Browser) => ({
    dedupeScope: `user:${b.session.user.id}`,
    uploadedById: b.session.user.id,
  });

  const password = async (role: Role) =>
    passwordSignIn(t, await emailForRole(role));

  const holds = (files: ReadonlyMap<string, Uint8Array>, paper: Buffer) =>
    [...files.values()].some((bytes) => paper.equals(bytes));

  // ---- a request that stays open -------------------------------------------------

  /**
   * Asks for a pack over a connection of its own, and gives the answer as soon
   * as it begins. `noticed` waits until the server knows that it was closed.
   */
  async function begun(b: Browser, scope: AuditPackScope) {
    const server: Server = t.app.getHttpServer();
    if (!server.listening) {
      await new Promise<void>((resolve) => {
        server.listen(0, "127.0.0.1", resolve);
      });
    }
    const { port } = server.address() as AddressInfo;
    const noticed = new Promise<void>((resolve) => {
      server.once("connection", (socket) => {
        socket.once("close", () => {
          resolve();
        });
      });
    });
    const answer = await new Promise<IncomingMessage>((resolve, reject) => {
      const asked = httpRequest(
        {
          host: "127.0.0.1",
          port,
          path: PACKS,
          method: "POST",
          agent: false,
          headers: {
            Cookie: b.cookieHeader(PACKS),
            [HEADERS.csrf]: b.csrf,
            "Content-Type": "application/json",
          },
        },
        resolve,
      );
      asked.on("error", reject);
      asked.end(JSON.stringify(scope));
    });
    return { answer, noticed };
  }

  /** Every drawn paper after the PO, which comes first, waits until the test lets it go or fails it. */
  function holdTheRest() {
    let go: (bytes: Uint8Array) => void = () => undefined;
    let fail: (error: Error) => void = () => undefined;
    const held = new Promise<Uint8Array>((resolve, reject) => {
      go = resolve;
      fail = reject;
    });
    vi.spyOn(
      t.app.get(SamplePapers, { strict: false }),
      "fileOf",
    ).mockImplementation((_set, { type }) => ({
      extension: "pdf",
      byteSize: 100,
      read: () =>
        type === "CUSTOMER_PO" ? Promise.resolve(makePdf("the PO")) : held,
    }));
    return {
      go: () => {
        go(makePdf("a later one"));
      },
      fail,
    };
  }

  /** What came, and whether the answer came to its end. A cut one ends with an error. */
  const whatCame = (res: IncomingMessage) =>
    new Promise<{ whole: boolean; bytes: Buffer }>((resolve) => {
      const pieces: Buffer[] = [];
      res.on("data", (piece: Buffer) => pieces.push(piece));
      res.on("close", () => {
        resolve({ whole: res.complete, bytes: Buffer.concat(pieces) });
      });
      res.on("error", () => undefined);
    });

  /** The last record of a ZIP is its last 22 bytes. No program opens one without it. */
  const canBeOpened = (bytes: Buffer) =>
    bytes.subarray(-22).includes("PK\u0005\u0006");

  // ---- who may ask -----------------------------------------------------------------

  describe("who may have one", () => {
    const scope = order("SO-0001");

    it("is nobody without a session", async () => {
      expect((await askContents(null, scope)).status).toBe(401);
      expect((await askPack(null, scope)).status).toBe(401);
    });

    it("is no role without the permission, and each refusal is on record", async () => {
      const others = ROLES.filter(
        (role) => !DEFAULT_ROLE_PERMISSIONS[role].includes("auditPacks.build"),
      );
      expect(others).toHaveLength(ROLES.length - 2);
      const before = (await rowsOf("auth.permission.refused")).length;
      for (const role of others) {
        const browser = await demoSignIn(t, role);
        expect((await askContents(browser, scope)).status, role).toBe(403);
        expect((await askPack(browser, scope)).status, role).toBe(403);
      }
      const refused = await rowsOf("auth.permission.refused");
      expect(refused).toHaveLength(before + others.length * 2);
      expect(await rowsOf("audit-pack.built")).toEqual([]);
    });

    it.each(ASKED)(
      "is nobody who may not have what a pack shows: %s",
      async (permission) => {
        await whileGranted("FINANCE", permission, false, async () => {
          const finance = await demoSignIn(t, "FINANCE");
          expect((await askContents(finance, scope)).status).toBe(403);
          expect((await askPack(finance, scope)).status).toBe(403);
        });
        const finance = await demoSignIn(t, "FINANCE");
        expect((await askContents(finance, scope)).status).toBe(200);
      },
    );

    it("is no other site that sends the person's cookies along", async () => {
      for (const csrf of [false, "made-up"]) {
        const res = await askPack(support, scope, csrf);
        expect(res.status).toBe(403);
        expect(errorOf(res).code).toBe("CSRF_INVALID");
      }
      expect(await rowsOf("audit-pack.built")).toEqual([]);
    });
  });

  // ---- what it refuses ---------------------------------------------------------------

  describe("what it refuses", () => {
    it.each([
      [{ kind: "year", value: "2026" }, "kind"],
      [{ kind: "month", value: "2026-13" }, "value"],
      [{ kind: "customer", value: "Quillon Trading" }, "value"],
      [{ kind: "order" }, "value"],
      [{}, "kind"],
    ])("is a scope that is none: %j", async (scope, path) => {
      const query = new URLSearchParams(scope as Record<string, string>);
      const asked = await call(
        t,
        support,
        "get",
        `${PACKS}/contents?${String(query)}`,
      );
      for (const res of [asked, await askPack(support, scope)]) {
        expect(res.status).toBe(400);
        const { code, details } = errorOf(res);
        expect(code).toBe("VALIDATION_FAILED");
        expect(details?.map((issue) => issue.path)).toContain(path);
      }
    });

    it.each<AuditPackScope>([
      { kind: "order", value: "SO-9999" },
      { kind: "order", value: "SO-20260101-0001" },
      { kind: "customer", value: "C-9999" },
      { kind: "vendor", value: "V-9999" },
    ])("is a number that nobody has: $value", async (scope) => {
      for (const res of [
        await askContents(support, scope),
        await askPack(support, scope),
      ]) {
        expect(res.status).toBe(404);
        expect(errorOf(res).code).toBe("NOT_FOUND");
      }
    });

    it("is an order that nobody has submitted", async () => {
      const draft = await call(t, support, "post", `${API}/orders`, {
        csrf: true,
        body: {
          customerNo: orders.customerNo,
          externalDocumentNo: "PO-PACK-DRAFT",
          orderDate: "2026-11-10",
          shipmentDate: null,
          prepaymentPercent: "0",
          lines: [{ itemNo: orders.itemNo, quantity: "1", unitPrice: "12.50" }],
        },
      });
      expect(draft.status, draft.text).toBe(201);
      const { orderNo } = (draft.body as { data: { orderNo: string } }).data;
      for (const res of [
        await askContents(support, order(orderNo)),
        await askPack(support, order(orderNo)),
      ]) {
        expect(res.status).toBe(409);
        expect(errorOf(res).details).toEqual([
          { path: "value", message: "order_not_submitted" },
        ]);
      }
    });

    it("is a pack with nothing in it, which the question says before", async () => {
      const [vendor] = dataset.vendors;
      if (!vendor) throw new Error("the set has no vendor");
      const scope = { kind: "vendor", value: vendor.no } as const;
      const visitor = await demoSignIn(t, "SUPPORT");
      expect(await contentsOf(visitor, scope)).toMatchObject({
        title: `${vendor.name} (${vendor.no})`,
        orders: 0,
        files: 0,
        leftOut: [],
        state: "empty",
      });
      const res = await askPack(visitor, scope);
      expect(res.status).toBe(409);
      expect(errorOf(res).details).toEqual([
        { path: "value", message: "empty" },
      ]);
      expect(await rowsOf("audit-pack.built")).toEqual([]);
    });
  });

  it("takes ten in a minute from one address, and does not count the questions", async () => {
    const nobodys = order("SO-9999");
    for (let asked = 0; asked < 10; asked += 1) {
      expect((await askPack(support, nobodys)).status).toBe(404);
    }
    const res = await askPack(support, nobodys);
    expect(res.status).toBe(429);
    expect(errorOf(res).code).toBe("RATE_LIMITED");
    expect((await askContents(support, nobodys)).status).toBe(404);
  });

  // ---- what it holds --------------------------------------------------------------------

  describe("the pack of a sample order", () => {
    it("is a ZIP with the index first and as many files as the question said, and one row in the trail", async () => {
      const { header, documents } = invoicedSample();
      const scope = order(header.no);
      const contents = await contentsOf(support, scope);
      expect(await rowsOf("audit-pack.built")).toEqual([]);
      const { res, bytes, files, index } = await packOf(support, scope);

      expect(res.headers).toMatchObject({
        "content-type": "application/zip",
        "content-disposition": `attachment; filename="audit-pack-${header.no}.zip"`,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
        "cross-origin-resource-policy": "same-origin",
        "x-accel-buffering": "no",
      });
      expect(rawHeaderValues(res, "content-security-policy")).toContain(
        "sandbox",
      );

      const [first, ...rest] = [...files.keys()];
      expect(first).toBe(INDEX);
      expect(rest).toHaveLength(contents.files);
      expect(contents.files).toBeGreaterThanOrEqual(4);
      expect(rest.every((path) => path.startsWith(`${header.no}/`))).toBe(true);
      for (const [path, file] of files) {
        expect(Buffer.from(file.subarray(0, 5)).toString(), path).toBe("%PDF-");
      }
      const came = documents.filter(({ status }) => status !== "expected");
      const without = contents.leftOut.reduce(
        (sum, { papers }) => sum + papers,
        0,
      );
      expect(contents.files + without).toBe(came.length);
      expect(index.join("\n")).toContain(header.externalDocumentNo);
      expect(index.join("\n")).toContain("USD ");

      const built = await rowsOf("audit-pack.built");
      expect(built).toHaveLength(1);
      const [row] = built;
      expect(row).toMatchObject({
        actor: { kind: "user", userId: support.session.user.id },
        entityType: "AuditPack",
        entityId: `order:${header.no}`,
        changes: {
          scope: "order",
          value: header.no,
          orders: 1,
          files: contents.files,
          leftOut: without,
          bytes: bytes.byteLength,
          sha256: createHash("sha256").update(bytes).digest("hex"),
          demoSession: true,
        },
      });
      const { buildMs } = row?.changes as { buildMs: number };
      expect(buildMs).toBeGreaterThan(0);
    });

    it("shows no price to a role that sees none, in the index as in the files", async () => {
      const { header } = invoicedSample();
      await whileGranted("WAREHOUSE", "auditPacks.build", true, async () => {
        const warehouse = await demoSignIn(t, "WAREHOUSE");
        const contents = await contentsOf(warehouse, order(header.no));
        const { files, index } = await packOf(warehouse, order(header.no));
        expect(contents.leftOut.map(({ why }) => why)).toContain("PRICES");
        const names = [...files.keys()].filter((path) => path !== INDEX);
        expect(names).toHaveLength(contents.files);
        expect(names.every((path) => path.includes("Packing list"))).toBe(true);
        const words = index.join("\n");
        expect(words).toContain("Amount hidden");
        expect(words).toContain("Shows prices");
        expect(words).not.toContain("USD");
      });
    });
  });

  describe("the pack of an order entered here", () => {
    it("tells what happened to the order, each thing with its own moment and person, and a payment once", async () => {
      const orderNo = await orders.submit("PO-PACK-0004", "2", {
        prepaymentPercent: "100",
      });
      await orders.checkStock(orderNo, true);
      await orders.doTask("SUPPORT", "SEND_PI", orderNo);
      await orders.pay(orderNo, "25.00");
      await orders.doTask("WAREHOUSE", "PACK_ORDER", orderNo);
      // It took milliseconds here. Give each of the first moves its own day.
      const days = {
        ORDER_STARTED: "2026-11-10T01:05:00Z",
        STOCK_CHECKED: "2026-11-11T02:15:00Z",
        PI_SENT: "2026-11-12T03:25:00Z",
      };
      for (const [type, day] of Object.entries(days)) {
        const { count } = await prismaOf(t).workflowEvent.updateMany({
          where: { type, instance: { orderRef: orderNo } },
          data: { occurredAt: new Date(day) },
        });
        expect(count, type).toBe(1);
      }

      const { index } = await packOf(support, order(orderNo));
      const from = index.indexOf("When | What happened | By");
      const history = index.slice(from + 1, -1);
      expect(history).toHaveLength(6);
      expect(history.slice(0, 3)).toEqual([
        "10 Nov 2026, 09:05 | Order submitted | Mei Tan",
        "11 Nov 2026, 10:15 | Stock checked: it covers the order | Priya Nair",
        expect.stringMatching(
          /^12 Nov 2026, 11:25 \| Proforma invoice PI-\d{8}-\d{4} sent \| Mei Tan$/,
        ),
      ]);
      expect(history[3]).toMatch(
        /\| Prepayment confirmed: USD 25\.00, paid on 11 Nov 2026, reference \| Grace Ong$/,
      );
      // The reference has no room left on that line.
      expect(history[4]).toBe(`TT-${orderNo}`);
      expect(history[5]).toMatch(/\| Packed \| Hafiz Rahman$/);
    });

    it("holds the very file that was uploaded, and never says its name", async () => {
      const orderNo = await orders.submit("PO-PACK-0001", "2");
      const bytes = makePdf("attached to an order");
      const sent = await postDocument(t, support, bytes, {
        attested: true,
        fileName: "private-name-of-a-file.pdf",
      });
      expect(sent.status, sent.text).toBe(202);
      const { id } = (sent.body as { data: { id: string } }).data;
      await prismaOf(t).document.update({ where: { id }, data: READ });
      const attached = await call(
        t,
        support,
        "post",
        orderAttachmentsPath(orderNo),
        { csrf: true, body: { documentId: id } },
      );
      expect(attached.status, attached.text).toBe(201);

      const { files, index } = await packOf(support, order(orderNo));
      expect([...files.keys()]).toEqual([INDEX, `${orderNo}/01 Document.pdf`]);
      expect(holds(files, bytes)).toBe(true);
      const words = index.join("\n");
      expect(words).toContain("PO PO-PACK-0001, ordered 10 Nov 2026");
      expect(words).not.toContain("private-name");

      // Another visitor learns that it is there, and nothing more.
      const visitor = await demoSignIn(t, "FINANCE");
      expect(await contentsOf(visitor, order(orderNo))).toMatchObject({
        files: 0,
        leftOut: [{ why: "OTHER_SIGN_IN", papers: 1 }],
        state: "ready",
      });
      const theirs = await packOf(visitor, order(orderNo));
      expect([...theirs.files.keys()]).toEqual([INDEX]);
      expect(theirs.index.join("\n")).toContain("In another sign-in");
    });

    it("holds a colleague's paper for staff, and none of it for a visitor", async () => {
      const orderNo = await orders.submit("PO-PACK-0002", "2");
      const finance = await password("FINANCE");
      const uploader = await password("SUPPORT");
      const paper = await store(staffScope(uploader), { orderNo });
      const { files } = await packOf(finance, order(orderNo));
      expect(holds(files, paper)).toBe(true);
      expect(
        (await contentsOf(await demoSignIn(t, "FINANCE"), order(orderNo)))
          .leftOut,
      ).toEqual([{ why: "OTHER_SIGN_IN", papers: 1 }]);
    });

    it("says that a file is missing, and still has everything else", async () => {
      const orderNo = await orders.submit("PO-PACK-0003", "2");
      const uploader = await password("SUPPORT");
      const by = staffScope(uploader);
      await store(by, { orderNo, lost: true });
      const kept = await store(by, { orderNo });
      const { files, index } = await packOf(uploader, order(orderNo));
      expect(files.size).toBe(2);
      expect(holds(files, kept)).toBe(true);
      expect(index.join("\n")).toContain("File missing or changed");
      // A later test asks for the month of this order, and counts what it gets.
      await prismaOf(t).document.deleteMany({ where: { orderNo } });
    });
  });

  describe("a paper with a vendor's bank account", () => {
    it("goes to Finance and to whoever uploaded it, and to no other colleague", async () => {
      const [, vendor] = dataset.vendors;
      if (!vendor) throw new Error("the set has no second vendor");
      const scope = { kind: "vendor", value: vendor.no } as const;
      const finance = await password("FINANCE");
      const colleague = await password("SUPPORT");
      const theirs = await store(staffScope(finance), { vendorNo: vendor.no });
      const mine = await store(staffScope(colleague), { vendorNo: vendor.no });

      const forFinance = await packOf(finance, scope);
      expect(holds(forFinance.files, theirs)).toBe(true);
      expect(holds(forFinance.files, mine)).toBe(true);

      expect((await contentsOf(colleague, scope)).leftOut).toEqual([
        { why: "BANK_DETAILS", papers: 1 },
      ]);
      const forSupport = await packOf(colleague, scope);
      expect(holds(forSupport.files, mine)).toBe(true);
      expect(holds(forSupport.files, theirs)).toBe(false);
      expect(forSupport.index.join("\n")).toContain("May show bank details");
    });
  });

  describe("the pack of a month", () => {
    it("has every order of the month, and the papers that came in for none", async () => {
      // The month with the oldest orders is a small one.
      const month = dataset.orders
        .map(({ header }) => header.orderDate.slice(0, 7))
        .reduce((least, one) => (one < least ? one : least));
      const uploader = await password("SUPPORT");
      const loose = await store(staffScope(uploader), {
        cameIn: `${month}-15T04:00:00Z`,
      });
      const scope = { kind: "month", value: month } as const;
      const contents = await contentsOf(uploader, scope);
      const { files, index } = await packOf(uploader, scope);

      const ordered = dataset.orders.filter(({ header }) =>
        header.orderDate.startsWith(month),
      );
      expect(contents.orders).toBeGreaterThanOrEqual(ordered.length);
      expect(files.size).toBe(contents.files + 1);
      const words = index.join("\n");
      for (const { header } of ordered) expect(words).toContain(header.no);
      expect(holds(files, loose)).toBe(true);
      expect(
        [...files.keys()].filter((path) => path.startsWith("Other papers/")),
      ).toEqual(["Other papers/01 Document.pdf"]);
      const row = (await rowsOf("audit-pack.built")).at(-1);
      expect(row).toMatchObject({
        entityId: `month:${month}`,
        changes: { orders: contents.orders, demoSession: false },
      });
    });
  });

  // ---- while it is made -------------------------------------------------------------

  describe("while a pack is made", () => {
    const scope = () => order(invoicedSample().header.no);

    it("the same sign-in has no second one, and another person has theirs", async () => {
      const held = holdTheRest();
      const first = (await begun(support, scope())).answer;
      expect(first.statusCode).toBe(200);
      const second = await askPack(support, scope());
      expect(second.status).toBe(429);
      expect(errorOf(second).code).toBe("RATE_LIMITED");
      const visitor = await demoSignIn(t, "FINANCE");
      const finance = (await begun(visitor, scope())).answer;
      expect(finance.statusCode).toBe(200);
      const both = [whatCame(first), whatCame(finance)];
      held.go();
      for (const { whole, bytes } of await Promise.all(both)) {
        expect([whole, canBeOpened(bytes)]).toEqual([true, true]);
      }
      vi.restoreAllMocks();
      expect((await askPack(support, scope())).status).toBe(200);
    });

    it("a person who goes away leaves a row that says so", async () => {
      const before = (await rowsOf("audit-pack.built")).length;
      const held = holdTheRest();
      const { answer, noticed } = await begun(support, scope());
      answer.destroy();
      await noticed;
      held.go();
      await vi.waitFor(async () => {
        const rows = await rowsOf("audit-pack.broken-off");
        expect(rows).toHaveLength(1);
        expect(rows[0]?.changes).toMatchObject({ scope: "order", files: 1 });
      });
      expect(await rowsOf("audit-pack.built")).toHaveLength(before);
      // Closing a page is nobody's fault.
      expect(t.logLines().map(({ msg }) => msg)).not.toContain(
        "An audit pack broke off",
      );
    });

    it("a failure cuts the download, and is on record and in the log", async () => {
      const before = (await rowsOf("audit-pack.broken-off")).length;
      const held = holdTheRest();
      const { answer } = await begun(support, scope());
      const came = whatCame(answer);
      held.fail(new Error("The store went away"));
      const { whole, bytes } = await came;
      expect([whole, canBeOpened(bytes)]).toEqual([false, false]);
      expect(bytes.byteLength).toBeGreaterThan(0);
      expect(await rowsOf("audit-pack.broken-off")).toHaveLength(before + 1);
      const line = t
        .logLines()
        .find(({ msg }) => msg === "An audit pack broke off");
      expect(line).toMatchObject({
        level: 50,
        err: { message: "The store went away" },
      });
    });

    it("no pack comes whole that the trail has no row of", async () => {
      const audit = t.app.get(AuditService);
      const record = audit.record.bind(audit);
      vi.spyOn(audit, "record").mockImplementation((input) =>
        input.action === "audit-pack.built"
          ? Promise.reject(new Error("The trail cannot be written"))
          : record(input),
      );
      const { answer } = await begun(support, scope());
      const { whole, bytes } = await whatCame(answer);
      expect(whole).toBe(false);
      // All the files have come, and still it is no archive.
      expect(bytes.includes(INDEX)).toBe(true);
      expect(canBeOpened(bytes)).toBe(false);
    });
  });
});

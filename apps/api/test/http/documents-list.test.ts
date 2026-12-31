import { randomBytes, randomUUID } from "node:crypto";
import {
  DEFAULT_ROLE_PERMISSIONS,
  DOCUMENT_STATES,
  DOCUMENT_STATUSES,
  documentListRowSchema,
  documentListSchema,
  documentPath,
  documentStateOf,
  errorEnvelopeSchema,
  ROLES,
  type DocumentStatus,
} from "@orderpilot/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  auditEvents,
  call,
  demoSignIn,
  emailForRole,
  passwordSignIn,
  type Browser,
} from "../support/auth.js";
import {
  DOCUMENTS_PATH,
  getDocument,
  makePdf,
  postDocument,
  prismaOf,
} from "../support/documents.js";
import { resetTestData } from "../support/reset.js";
import { createTestApp, type TestApp } from "../support/test-app.js";

// Synthetic data only. Reading stays off (the test default), so an upload rests
// at UPLOADED and no job runs; further rows are seeded straight into the
// visitor's scope, within the table's own checks. Times are minutes before now.

const MINUTE = 60_000;
const minutesAgo = (n: number): Date => new Date(Date.now() - n * MINUTE);
const list = (t: TestApp, b: Browser | null, query = "") =>
  call(t, b, "get", `${DOCUMENTS_PATH}${query}`);

interface Visitor {
  readonly browser: Browser;
  readonly scope: string;
  readonly sessionFamilyId: string | null;
  readonly uploadedById: string;
  readonly firstId: string;
}

describe("listing a person's own documents (#524, ADR 0094)", () => {
  let t: TestApp;
  beforeAll(async () => {
    await resetTestData();
    t = await createTestApp({
      DOCUMENT_UPLOADS_PER_HOUR: "500",
      DOCUMENT_UPLOADS_PER_DAY: "5000",
    });
  }, 60_000);
  afterAll(async () => {
    await t.close();
  });

  /** The visitor uploads one small PDF, and the test learns the scope from its row. */
  async function visitorFrom(browser: Browser): Promise<Visitor> {
    const res = await postDocument(t, browser, makePdf(randomUUID()));
    expect(res.status).toBe(202);
    const id = (res.body as { data: { id: string } }).data.id;
    const row = await prismaOf(t).document.findUniqueOrThrow({ where: { id } });
    return {
      browser,
      scope: row.dedupeScope,
      sessionFamilyId: row.sessionFamilyId,
      uploadedById: row.uploadedById,
      firstId: id,
    };
  }
  const demoVisitor = async (role: "SUPPORT" | "WAREHOUSE" = "SUPPORT") =>
    visitorFrom(await demoSignIn(t, role));

  /** A row in the visitor's scope, made within the table's checks. */
  async function seed(
    v: Visitor,
    extra: {
      status?: DocumentStatus;
      fileName?: string;
      objectKey?: string;
      createdAt?: Date;
      id?: string;
    } = {},
  ) {
    const status = extra.status ?? "UPLOADED";
    const deleted = status === "DELETED";
    return prismaOf(t).document.create({
      data: {
        ...(extra.id === undefined ? {} : { id: extra.id }),
        fileName: deleted ? "" : (extra.fileName ?? "seeded.pdf"),
        byteSize: 1234,
        sha256: randomBytes(32).toString("hex"),
        objectKey: extra.objectKey ?? `documents/2026/12/${randomUUID()}.pdf`,
        status,
        attested: false,
        attestedById: null,
        uploadedById: v.uploadedById,
        sessionFamilyId: v.sessionFamilyId,
        dedupeScope: v.scope,
        createdAt: extra.createdAt ?? minutesAgo(10),
        ...(status === "CONFIRMED"
          ? { confirmedAt: minutesAgo(5), confirmedById: v.uploadedById }
          : {}),
        ...(deleted
          ? { deletedAt: minutesAgo(5), deleteReasonCode: "RETENTION" }
          : {}),
      },
    });
  }

  const page = (res: { body: unknown }) => documentListSchema.parse(res.body);

  it("answers 401 with no session", async () => {
    const res = await list(t, null);
    expect(res.status).toBe(401);
    errorEnvelopeSchema.parse(res.body);
  });

  it("refuses every role without documents.read at the guard with 403, audited as auth.permission.refused for documents.read", async () => {
    const refused = ROLES.filter(
      (role) => !DEFAULT_ROLE_PERMISSIONS[role].includes("documents.read"),
    );
    // The loop must never be empty: the System admin never reads documents.
    expect(refused).toContain("SYSTEM_ADMIN");
    for (const role of refused) {
      const before = (await auditEvents(t)).length;
      const res = await list(t, await demoSignIn(t, role));
      expect(res.status, role).toBe(403);
      errorEnvelopeSchema.parse(res.body);
      const rows = (await auditEvents(t))
        .slice(before)
        .filter((e) => e.action === "auth.permission.refused");
      expect(rows.length, role).toBe(1);
      expect(JSON.stringify(rows[0]?.changes)).toContain("documents.read");
    }
  });

  it("refuses page 0, a page past the cap, a page size of 201, NEEDS_REVIEW and DELETED as a state with 400 in the one envelope", async () => {
    const b = await demoSignIn(t, "SUPPORT");
    for (const query of [
      "?page=0",
      // A skip this large overflows the database's integer, so it must stop at the schema.
      "?page=99999999999&pageSize=200",
      "?pageSize=201",
      "?state=NEEDS_REVIEW",
      "?state=DELETED",
    ]) {
      const res = await list(t, b, query);
      expect(res.status, query).toBe(400);
      expect(errorEnvelopeSchema.parse(res.body).error.code).toBe(
        "VALIDATION_FAILED",
      );
    }
  });

  it("lists a person's own uploads newest first, each with the fields of a row and nothing else", async () => {
    const v = await demoVisitor();
    await seed(v, { fileName: "older.pdf", createdAt: minutesAgo(30) });
    await seed(v, { fileName: "newer.pdf", createdAt: minutesAgo(20) });
    const res = await list(t, v.browser);
    expect(res.status).toBe(200);
    const body = page(res);
    expect(body.data.map((r) => r.name)).toEqual([
      expect.stringMatching(/\.pdf$/),
      "newer.pdf",
      "older.pdf",
    ]);
    expect(body.data[0]?.id).toBe(v.firstId);
    // On the answer itself: the schema that reads it would drop a key too many.
    for (const row of (res.body as { data: object[] }).data) {
      expect(Object.keys(row).sort()).toEqual(
        Object.keys(documentListRowSchema.shape).sort(),
      );
    }
    const raw = JSON.stringify(res.body);
    const stored = await prismaOf(t).document.findMany({
      where: { dedupeScope: v.scope },
    });
    for (const row of stored) {
      expect(raw).not.toContain(row.sha256);
      expect(raw).not.toContain(row.objectKey);
    }
    expect(raw).not.toContain("family:");
    expect(raw).not.toContain("user:");
    if (v.sessionFamilyId !== null)
      expect(raw).not.toContain(v.sessionFamilyId);
  });

  it("never lists or counts another demo visitor's upload of the same role", async () => {
    const a = await demoVisitor();
    const b = await demoVisitor();
    await seed(a);
    await seed(b);
    await seed(b);
    const mine = page(await list(t, a.browser));
    expect(mine.meta.total).toBe(2);
    expect(mine.data.map((r) => r.id)).not.toContain(b.firstId);
    expect(page(await list(t, b.browser)).meta.total).toBe(3);
  });

  it("keeps a password sign-in and a demo sign-in of one account apart", async () => {
    const demo = await demoVisitor();
    const password = await visitorFrom(
      await passwordSignIn(t, await emailForRole("SUPPORT")),
    );
    await seed(password);
    const seenByDemo = page(await list(t, demo.browser));
    const seenByPassword = page(await list(t, password.browser));
    expect(seenByDemo.data.map((r) => r.id)).not.toContain(password.firstId);
    expect(seenByPassword.data.map((r) => r.id)).not.toContain(demo.firstId);
    expect(seenByDemo.meta.total).toBe(1);
  });

  it("never lists or counts a deleted upload", async () => {
    const v = await demoVisitor();
    const person = await seed(v);
    await seed(v, { status: "DELETED" });
    const before = page(await list(t, v.browser));
    expect(before.meta.total).toBe(2);
    const del = await call(t, v.browser, "delete", documentPath(person.id), {
      csrf: true,
    });
    expect(del.status).toBe(200);
    for (const query of ["", ...DOCUMENT_STATES.map((s) => `?state=${s}`)]) {
      const body = page(await list(t, v.browser, query));
      expect(
        body.data.map((r) => r.id),
        query,
      ).not.toContain(person.id);
    }
    expect(page(await list(t, v.browser)).meta.total).toBe(1);
  });

  it("answers 200 for GET /documents/:id for exactly the ids it lists", async () => {
    const a = await demoVisitor();
    const b = await demoVisitor();
    const gone = await seed(a, { status: "DELETED" });
    const mine = await seed(a, { status: "NEEDS_REVIEW" });
    const theirs = await seed(b);
    const listed = page(await list(t, a.browser)).data.map((r) => r.id);
    const readable: string[] = [];
    for (const id of [a.firstId, mine.id, gone.id, theirs.id]) {
      if ((await getDocument(t, a.browser, id)).status === 200) {
        readable.push(id);
      }
    }
    expect(listed.sort()).toEqual(readable.sort());
  });

  it("pages on the server: the next rows on page 2, the full total on every page, and an empty page past the end with the same total", async () => {
    const v = await demoVisitor();
    for (let i = 1; i < 7; i += 1) {
      await seed(v, {
        fileName: `row-${String(i)}.pdf`,
        createdAt: minutesAgo(10 + i),
      });
    }
    const one = page(await list(t, v.browser, "?pageSize=3&page=1"));
    const two = page(await list(t, v.browser, "?pageSize=3&page=2"));
    const three = page(await list(t, v.browser, "?pageSize=3&page=3"));
    const past = page(await list(t, v.browser, "?pageSize=3&page=9"));
    expect([one, two, three].map((p) => p.data.length)).toEqual([3, 3, 1]);
    expect(
      new Set([...one.data, ...two.data, ...three.data].map((r) => r.id)).size,
    ).toBe(7);
    for (const p of [one, two, three, past]) expect(p.meta.total).toBe(7);
    expect(two.meta).toEqual({ page: 2, pageSize: 3, total: 7, close: false });
    expect(past.data).toEqual([]);
  });

  it("orders two uploads of the same millisecond by id, so paging never repeats or skips one", async () => {
    const v = await demoVisitor();
    const at = minutesAgo(2);
    // Inserted in the opposite order to their ids.
    await seed(v, {
      id: "0198f2c8-0000-7000-8000-0000000000b2",
      createdAt: at,
    });
    await seed(v, {
      id: "0198f2c8-0000-7000-8000-0000000000b1",
      createdAt: at,
    });
    const ids: string[] = [];
    for (const p of [1, 2, 3]) {
      ids.push(
        ...page(
          await list(t, v.browser, `?pageSize=1&page=${String(p)}`),
        ).data.map((r) => r.id),
      );
    }
    expect(new Set(ids).size).toBe(3);
    // The visitor's own first upload is the newest, so the seeded pair follows it.
    expect(ids.slice(1, 3)).toEqual([
      "0198f2c8-0000-7000-8000-0000000000b2",
      "0198f2c8-0000-7000-8000-0000000000b1",
    ]);
  });

  it("filters by state: each of the six holds exactly its statuses", async () => {
    const v = await demoVisitor();
    const listed = DOCUMENT_STATUSES.filter((s) => s !== "DELETED");
    for (const status of listed) await seed(v, { status });
    await seed(v, { status: "DELETED" });
    for (const state of DOCUMENT_STATES) {
      const body = page(
        await list(t, v.browser, `?state=${state}&pageSize=200`),
      );
      const expected = listed.filter(
        (s) => documentStateOf(s) === state,
      ).length;
      // The first upload is UPLOADED.
      const extra = state === "uploaded" ? 1 : 0;
      expect(body.meta.total, state).toBe(expected + extra);
      for (const row of body.data) expect(row.state, state).toBe(state);
    }
  });

  it("says each kind from its stored key", async () => {
    const v = await demoVisitor();
    const keys = ["pdf", "png", "jpg", "xlsx", "csv", "bin"];
    for (const [i, ext] of keys.entries()) {
      await seed(v, {
        fileName: `kind-${ext}`,
        objectKey: `documents/2026/12/${randomUUID()}.${ext}`,
        createdAt: minutesAgo(20 + i),
      });
    }
    const body = page(await list(t, v.browser, "?pageSize=200"));
    const kindOf = (name: string) =>
      body.data.find((r) => r.name === name)?.kind;
    expect(kindOf("kind-pdf")).toBe("pdf");
    expect(kindOf("kind-png")).toBe("png");
    expect(kindOf("kind-jpg")).toBe("jpeg");
    expect(kindOf("kind-xlsx")).toBe("xlsx");
    expect(kindOf("kind-csv")).toBe("csv");
    expect(kindOf("kind-bin")).toBeNull();
  });

  it("gives a role that uploads nothing its own empty page, not a refusal", async () => {
    const res = await list(t, await demoSignIn(t, "WAREHOUSE"));
    expect(res.status).toBe(200);
    const body = page(res);
    expect(body.data).toEqual([]);
    expect(body.meta.total).toBe(0);
  });
});

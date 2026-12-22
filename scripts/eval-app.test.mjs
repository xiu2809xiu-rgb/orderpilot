import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";

import {
  AppClient,
  appRefusals,
  assertAllowedFile,
  chooseCases,
  collect,
  collectTypes,
  costLine,
  keptReport,
  limitRefusal,
  undeletedReport,
  parseArgs,
  pickCases,
  pickTypeCases,
  typesWarning,
  warning,
} from "./eval-app.mjs";

const ROOT = join(import.meta.dirname, "..");
const DEMO = join(ROOT, "apps/web/public/demo-documents");

// A stand-in for the app: no stack, no model, no key. It checks what a real
// app would check (the cookie, the CSRF header, the statement that the file is
// synthetic) and serves a document that is read after two polls.
function standIn() {
  /** @type {{ uploads: { name: string, bytes: number }[], deletes: string[], bad: string[] }} */
  const seen = { uploads: [], deletes: [], bad: [] };
  let polls = 0;
  const control = { deleteStatus: 200 };
  const server = createServer((req, res) => {
    /** @param {number} code @param {object} body @param {Record<string, string | string[]>} [headers] */
    const send = (code, body, headers = {}) => {
      res.writeHead(code, { "content-type": "application/json", ...headers });
      res.end(JSON.stringify(body));
    };
    /** @type {Buffer[]} */
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const url = req.url ?? "";
      if (url === "/api/v1/auth/demo-login") {
        return send(
          200,
          { data: {} },
          {
            "set-cookie": ["op_access=a; Path=/", "op_csrf=csrf-token; Path=/"],
          },
        );
      }
      if (!String(req.headers.cookie).includes("op_access=a"))
        return send(401, {});
      if (req.method === "POST" && url === "/api/v1/documents") {
        if (req.headers["x-csrf-token"] !== "csrf-token") seen.bad.push("csrf");
        if (req.headers["x-synthetic-attested"] !== "true")
          seen.bad.push("attested");
        seen.uploads.push({
          name: decodeURIComponent(String(req.headers["x-file-name"])),
          bytes: Buffer.concat(chunks).length,
        });
        return send(202, {
          data: {
            id: `doc-${String(seen.uploads.length)}`,
            status: "UPLOADED",
            duplicate: false,
          },
        });
      }
      if (req.method === "GET" && /^\/api\/v1\/documents\/doc-\d+$/.test(url)) {
        polls += 1;
        const status = polls % 3 === 0 ? "NEEDS_REVIEW" : "EXTRACTING";
        return send(200, { data: { status, reasonCode: null } });
      }
      if (req.method === "GET" && url.endsWith("/fields")) {
        return send(200, {
          data: {
            reader: {
              mock: false,
              model: "stand-in-model",
              promptVersion: "po-9",
              readAt: "2026-12-18T00:00:00.000Z",
            },
            fields: [
              { id: "poNumber", value: "PO-1", confidence: 0.95, review: {} },
            ],
          },
        });
      }
      if (req.method === "DELETE") {
        seen.deletes.push(url);
        if (control.deleteStatus !== 200) return send(control.deleteStatus, {});
        return send(200, { data: {} });
      }
      return send(404, {});
    });
  });
  return { server, seen, control };
}

describe("pnpm eval:app against a stand-in for the app", () => {
  const { server, seen } = standIn();
  let base = "";
  before(async () => {
    await new Promise((r) => server.listen(0, "127.0.0.1", () => r(undefined)));
    const address = server.address();
    base = `http://127.0.0.1:${String(address !== null && typeof address === "object" ? address.port : 0)}`;
  });
  after(() => server.close());

  it("signs in, uploads with the synthetic statement and the CSRF header, waits, reads the fields and who read them, and deletes the upload", async () => {
    const client = new AppClient(base);
    await client.signInAsSupport();
    const cases = [
      {
        id: "demo/po-table-so-0115",
        pdfPath: join(DEMO, "po-table-so-0115.pdf"),
      },
    ];
    const { results, undeleted } = await collect(client, cases, {
      intervalMs: 5,
    });
    assert.deepEqual(undeleted, []);
    assert.deepEqual(results, [
      {
        caseId: "demo/po-table-so-0115",
        error: null,
        reader: {
          mock: false,
          model: "stand-in-model",
          promptVersion: "po-9",
        },
        fields: [{ id: "poNumber", value: "PO-1", confidence: 0.95 }],
      },
    ]);
    assert.deepEqual(seen.bad, []);
    assert.equal(seen.uploads.length, 1);
    assert.ok((seen.uploads[0]?.bytes ?? 0) > 1000);
    assert.deepEqual(seen.deletes, ["/api/v1/documents/doc-1"]);
  });

  it("records a case with an error, and no fields, when the app does not answer", async () => {
    const client = new AppClient("http://127.0.0.1:1");
    const { results } = await collect(
      client,
      [
        {
          id: "demo/po-table-so-0115",
          pdfPath: join(DEMO, "po-table-so-0115.pdf"),
        },
      ],
      { intervalMs: 5 },
    );
    assert.equal(results.length, 1);
    assert.equal(results[0]?.fields.length, 0);
    assert.notEqual(results[0]?.error, null);
  });
});

describe("pnpm eval:app when the app will not delete an upload", () => {
  const cases = [
    {
      id: "demo/po-table-so-0115",
      pdfPath: join(DEMO, "po-table-so-0115.pdf"),
    },
  ];

  it("lists the upload with its case id and the 403, and keeps the measurement", async () => {
    const { server, control } = standIn();
    await new Promise((r) => server.listen(0, "127.0.0.1", () => r(undefined)));
    control.deleteStatus = 403;
    try {
      const address = server.address();
      const client = new AppClient(
        `http://127.0.0.1:${String(address !== null && typeof address === "object" ? address.port : 0)}`,
      );
      await client.signInAsSupport();
      const { results, undeleted } = await collect(client, cases, {
        intervalMs: 5,
      });
      assert.equal(results[0]?.error, null);
      assert.equal(undeleted.length, 1);
      assert.equal(undeleted[0]?.caseId, "demo/po-table-so-0115");
      assert.equal(undeleted[0]?.status, 403);
      const text = undeletedReport(undeleted).join("\n");
      assert.match(
        text,
        /demo\/po-table-so-0115: the delete was refused with 403/,
      );
      assert.match(text, /pnpm local:setup/);
    } finally {
      server.close();
    }
  });

  it("names a refusal other than 403 and does not blame the permission", async () => {
    const { server, control } = standIn();
    await new Promise((r) => server.listen(0, "127.0.0.1", () => r(undefined)));
    control.deleteStatus = 409;
    try {
      const address = server.address();
      const client = new AppClient(
        `http://127.0.0.1:${String(address !== null && typeof address === "object" ? address.port : 0)}`,
      );
      await client.signInAsSupport();
      const { undeleted } = await collect(client, cases, { intervalMs: 5 });
      assert.equal(undeleted[0]?.status, 409);
      const text = undeletedReport(undeleted).join("\n");
      assert.match(text, /the delete was refused with 409/);
      assert.doesNotMatch(text, /local:setup/);
    } finally {
      server.close();
    }
  });

  it("lists an upload whose delete throws, with the error", async () => {
    const { server } = standIn();
    await new Promise((r) => server.listen(0, "127.0.0.1", () => r(undefined)));
    try {
      const address = server.address();
      const base = `http://127.0.0.1:${String(address !== null && typeof address === "object" ? address.port : 0)}`;
      // Reject inside fetch, so the real remove() is the code under test.
      const real = new AppClient(base, (input, init) =>
        init?.method === "DELETE"
          ? Promise.reject(new Error("socket hang up"))
          : fetch(input, init),
      );
      await real.signInAsSupport();
      const { undeleted } = await collect(real, cases, { intervalMs: 5 });
      assert.equal(undeleted.length, 1);
      assert.equal(undeleted[0]?.status, null);
      const text = undeletedReport(undeleted).join("\n");
      assert.match(text, /the delete failed \(socket hang up\)/);
      assert.doesNotMatch(text, /local:setup/);
    } finally {
      server.close();
    }
  });

  it("reports nothing when every upload was deleted", async () => {
    assert.deepEqual(undeletedReport([]), []);
  });
});

describe("pnpm eval:app refuses", () => {
  it("to run when CI is set", () => {
    assert.equal(appRefusals({ CI: "true" }).length, 1);
    assert.equal(appRefusals({}).length, 0);
    const run = spawnSync(
      process.execPath,
      [join(ROOT, "scripts/eval-app.mjs")],
      {
        env: { ...process.env, CI: "true" },
        encoding: "utf8",
      },
    );
    assert.equal(run.status, 1);
    assert.match(run.stderr, /never in CI/);
  });

  it("any file outside the demo folder, the hold-out folder and the fixtures, so a client sample is never uploaded", () => {
    assert.ok(assertAllowedFile(join(DEMO, "po-table-so-0115.pdf")));
    for (const outside of [
      join(ROOT, "samples/README.md"),
      join(ROOT, "package.json"),
      join(DEMO, "..", "index.html"),
    ]) {
      assert.throws(
        () => assertAllowedFile(outside),
        /Refused|ENOENT/,
        outside,
      );
    }
    assert.throws(() => assertAllowedFile(join(DEMO, "README.md")), /Refused/);
    assert.throws(
      () => assertAllowedFile(join(ROOT, "samples/README.md")),
      /Refused/,
    );
  });

  it("an upload by the client of a file outside the folders, before any request is made", async () => {
    let calls = 0;
    const client = new AppClient("http://x", () => {
      calls += 1;
      return Promise.reject(new Error("no network"));
    });
    await assert.rejects(
      client.upload(join(ROOT, "package.json"), "x.pdf"),
      /Refused/,
    );
    assert.equal(calls, 0);
  });

  it("an unknown option, a negative hold-out count and a hold-out shorter than asked, and takes the hold-out documents only as asked", () => {
    assert.throws(() => parseArgs(["--providers", "gemini"]), /Unknown option/);
    assert.throws(() => parseArgs(["--holdout", "-3"]), /whole number/);
    // Listed as the folder sorts them: every boxed document, then every branded one, and so on.
    const layouts = ["boxed", "branded", "letter", "table"];
    const all = [
      { id: "a", set: "demo", layout: "boxed", pdfPath: "a" },
      { id: "c", set: "chromium", layout: "chromium", pdfPath: "c" },
      ...layouts.flatMap((layout) =>
        Array.from({ length: 10 }, (_, i) => ({
          id: `${layout}-${String(i)}`,
          set: "holdout",
          layout,
          pdfPath: "h",
        })),
      ),
    ];
    assert.equal(pickCases(all, 0).length, 2);
    assert.deepEqual(
      pickCases(all, 6).map((c) => c.id),
      [
        "a",
        "c",
        "boxed-0",
        "branded-0",
        "letter-0",
        "table-0",
        "boxed-1",
        "branded-1",
      ],
    );
    assert.throws(
      () => pickCases(all.slice(0, 4), 3),
      /has 2 documents, fewer than the 3 asked for\. pnpm eval writes the whole hold-out/,
    );
  });

  it("to start without telling the person the count and the cost", () => {
    const text = warning(6, "http://localhost:3000");
    assert.match(text, /6 synthetic PO documents/);
    assert.match(text, /paid call/);
    assert.match(text, /AI_DAILY_CALL_LIMIT/);
    assert.match(text, /Type yes/);
  });
});

describe("pnpm eval:app picks the hold-out", () => {
  it("one of each layout first, so four documents cover the four layouts", () => {
    const all = ["boxed", "branded", "letter", "table"].flatMap((layout) =>
      Array.from({ length: 10 }, (_, i) => ({
        id: `${layout}-${String(i)}`,
        set: "holdout",
        layout,
        pdfPath: "h",
      })),
    );
    assert.deepEqual(
      new Set(pickCases(all, 4).map((c) => c.layout)),
      new Set(["boxed", "branded", "letter", "table"]),
    );
  });
});

// A second stand-in, for the type run: the document view carries the
// classification as packages/shared/src/documents.ts says (a nullable object
// with type, confidence and reader), read after the first poll. The stand-in
// above is left as it was.
function typeStandIn() {
  /** @type {{ uploads: string[], deletes: string[], bad: string[], fieldCalls: number }} */
  const seen = { uploads: [], deletes: [], bad: [], fieldCalls: 0 };
  /** @type {{ status: Record<string, string>, nullFor: Set<string> }} */
  const control = { status: {}, nullFor: new Set() };
  /** @type {Map<string, string>} */
  const names = new Map();
  const server = createServer((req, res) => {
    /** @param {number} code @param {object} body @param {Record<string, string | string[]>} [headers] */
    const send = (code, body, headers = {}) => {
      res.writeHead(code, { "content-type": "application/json", ...headers });
      res.end(JSON.stringify(body));
    };
    req.resume();
    req.on("end", () => {
      const url = req.url ?? "";
      if (url === "/api/v1/auth/demo-login") {
        return send(
          200,
          { data: {} },
          {
            "set-cookie": ["op_access=a; Path=/", "op_csrf=csrf-token; Path=/"],
          },
        );
      }
      if (req.method === "POST" && url === "/api/v1/documents") {
        if (req.headers["x-csrf-token"] !== "csrf-token") seen.bad.push("csrf");
        if (req.headers["x-synthetic-attested"] !== "true")
          seen.bad.push("attested");
        const name = decodeURIComponent(String(req.headers["x-file-name"]));
        seen.uploads.push(name);
        const id = `doc-${String(seen.uploads.length)}`;
        names.set(id, name);
        return send(202, {
          data: { id, status: "UPLOADED", duplicate: false },
        });
      }
      const one = /^\/api\/v1\/documents\/(doc-\d+)$/.exec(url);
      if (req.method === "GET" && one !== null) {
        const name = names.get(String(one[1])) ?? "";
        return send(200, {
          data: {
            status: control.status[name] ?? "NEEDS_REVIEW",
            reasonCode: null,
            classification: control.nullFor.has(name)
              ? null
              : {
                  type: name.includes("awb") ? "AWB" : "PACKING_LIST",
                  confidence: 0.95,
                  uncertain: false,
                  reader: {
                    mock: true,
                    model: "mock-po-rules",
                    promptVersion: "type-1",
                    readAt: "2026-12-23T00:00:00.000Z",
                  },
                },
          },
        });
      }
      if (req.method === "GET" && url.endsWith("/fields")) {
        seen.fieldCalls += 1;
        return send(200, { data: { fields: [] } });
      }
      if (req.method === "DELETE") {
        seen.deletes.push(url);
        return send(200, { data: {} });
      }
      return send(404, {});
    });
  });
  return { server, seen, control };
}

/** @param {ReturnType<typeof typeStandIn>["server"]} server */
async function clientOf(server) {
  await new Promise((r) => server.listen(0, "127.0.0.1", () => r(undefined)));
  const address = server.address();
  const client = new AppClient(
    `http://127.0.0.1:${String(address !== null && typeof address === "object" ? address.port : 0)}`,
  );
  await client.signInAsSupport();
  return client;
}

const FIXTURES = join(ROOT, "apps/api/test/fixtures/documents");
const typeCases = [
  { id: "types/fixture/type-awb", pdfPath: join(FIXTURES, "type-awb.pdf") },
  {
    id: "types/fixture/type-other",
    pdfPath: join(FIXTURES, "type-other.pdf"),
  },
];

/** The 70 cases as the CLI lists them: 6 demo non-POs, 3 fixtures, a PO fixture, 5 demo POs and 55 hold-out. */
function listing() {
  /** @param {string} id @param {string} set @param {string} expected @param {boolean} readable */
  const row = (id, set, expected, readable) => ({
    id,
    set,
    layout: "x",
    pdfPath: "p",
    expected,
    readable,
  });
  return [
    ...Array.from({ length: 5 }, (_, i) =>
      row(`types/demo/po-${String(i)}`, "demo", "CUSTOMER_PO", true),
    ),
    ...Array.from({ length: 3 }, (_, i) =>
      row(`types/demo/pi-${String(i)}`, "demo", "PROFORMA_INVOICE", true),
    ),
    ...Array.from({ length: 2 }, (_, i) =>
      row(`types/demo/pl-${String(i)}`, "demo", "PACKING_LIST", true),
    ),
    row("types/demo/invoice", "demo", "SALES_INVOICE", true),
    row("types/fixture/chromium", "fixture", "CUSTOMER_PO", true),
    row("types/fixture/type-awb", "fixture", "AWB", false),
    row(
      "types/fixture/type-bill-of-lading",
      "fixture",
      "BILL_OF_LADING",
      false,
    ),
    row("types/fixture/type-other", "fixture", "OTHER", false),
    ...Array.from({ length: 55 }, (_, i) =>
      row(`types/holdout/h-${String(i)}`, "holdout", "CUSTOMER_PO", true),
    ),
  ];
}

describe("pnpm eval:app --types against a stand-in whose document view carries the classification", () => {
  it("reads the stored type and confidence from the document, never calls the fields, and deletes each upload", async () => {
    const { server, seen } = typeStandIn();
    try {
      const client = await clientOf(server);
      const { results, undeleted, kept } = await collectTypes(
        client,
        typeCases,
        { intervalMs: 5 },
      );
      assert.deepEqual(results[0], {
        caseId: "types/fixture/type-awb",
        error: null,
        classification: {
          type: "AWB",
          confidence: 0.95,
          reader: {
            mock: true,
            model: "mock-po-rules",
            promptVersion: "type-1",
          },
        },
      });
      assert.equal(results[1]?.classification?.type, "PACKING_LIST");
      assert.deepEqual(undeleted, []);
      assert.deepEqual(kept, []);
      assert.deepEqual(seen.deletes, [
        "/api/v1/documents/doc-1",
        "/api/v1/documents/doc-2",
      ]);
      assert.equal(seen.fieldCalls, 0);
      assert.deepEqual(seen.bad, []);
    } finally {
      server.close();
    }
  });

  it("records an error, and no guessed type, when the classification is null or the document did not end in NEEDS_REVIEW", async () => {
    const { server, control } = typeStandIn();
    control.nullFor.add("types-fixture-type-awb.pdf");
    control.status["types-fixture-type-other.pdf"] = "UNSUPPORTED";
    try {
      const client = await clientOf(server);
      const { results } = await collectTypes(client, typeCases, {
        intervalMs: 5,
      });
      assert.equal(results[0]?.classification, null);
      assert.match(String(results[0]?.error), /stored no type/);
      assert.equal(results[1]?.classification, null);
      assert.match(String(results[1]?.error), /ended UNSUPPORTED/);
    } finally {
      server.close();
    }
  });

  it("keeps the uploads with --keep, deletes none, and says so", async () => {
    const { server, seen } = typeStandIn();
    try {
      assert.equal(parseArgs(["--types", "--keep"]).keep, true);
      const client = await clientOf(server);
      const { kept, undeleted } = await collectTypes(client, typeCases, {
        keep: true,
        intervalMs: 5,
      });
      assert.deepEqual(seen.deletes, []);
      assert.deepEqual(undeleted, []);
      assert.equal(kept.length, 2);
      const text = keptReport(kept).join("\n");
      assert.match(text, /--keep: 2 upload\(s\) were kept/);
      assert.match(text, /types\/fixture\/type-awb/);
      assert.deepEqual(keptReport([]), []);
    } finally {
      server.close();
    }
  });

  it("leaves the default collector as it was: no classification in a result, and the fields are read", async () => {
    const { server, seen } = standIn();
    await new Promise((r) => server.listen(0, "127.0.0.1", () => r(undefined)));
    try {
      const address = server.address();
      const client = new AppClient(
        `http://127.0.0.1:${String(address !== null && typeof address === "object" ? address.port : 0)}`,
      );
      await client.signInAsSupport();
      const out = await collect(
        client,
        [{ id: "demo/a", pdfPath: join(DEMO, "po-table-so-0115.pdf") }],
        { intervalMs: 5 },
      );
      assert.deepEqual(Object.keys(out).sort(), ["results", "undeleted"]);
      assert.deepEqual(Object.keys(out.results[0] ?? {}).sort(), [
        "caseId",
        "error",
        "fields",
        "reader",
      ]);
      assert.deepEqual(seen.deletes, ["/api/v1/documents/doc-1"]);
    } finally {
      server.close();
    }
  });
});

describe("pnpm eval:app --types refuses and counts", () => {
  it("is refused with --holdout, in either order, and still takes the other options", () => {
    assert.throws(
      () => parseArgs(["--types", "--holdout", "4"]),
      /--types cannot be combined with --holdout/,
    );
    assert.throws(
      () => parseArgs(["--holdout", "0", "--types"]),
      /--types cannot be combined with --holdout/,
    );
    assert.equal(parseArgs(["--types"]).types, true);
    assert.equal(parseArgs([]).types, false);
    assert.equal(parseArgs(["--holdout", "4"]).holdout, 4);
  });

  it("picks the nine documents that are not POs and not hold-out, never a PO", () => {
    const picked = pickTypeCases(listing());
    assert.equal(picked.length, 9);
    assert.ok(picked.every((c) => c.expected !== "CUSTOMER_PO"));
    assert.ok(picked.every((c) => c.set !== "holdout"));
  });

  it("holds the type run to the same limit of 10 as the default run, by the one check", () => {
    const eleven = Array.from({ length: 11 }, (_, i) => ({
      id: `types/fixture/x-${String(i)}`,
      set: "fixture",
      layout: "x",
      pdfPath: "p",
      expected: "OTHER",
    }));
    assert.throws(
      () => chooseCases({ types: true, holdout: 0 }, eleven),
      /11 documents is over the app's limit of 10 uploads an hour\.$/,
    );
    const own = eleven.map((c) => ({ ...c, set: "demo" }));
    assert.throws(
      () => chooseCases({ types: false, holdout: 0 }, own),
      /11 documents is over the app's limit of 10 uploads an hour\. Use a smaller --holdout\./,
    );
    assert.equal(limitRefusal(10), null);
    assert.equal(chooseCases({ types: true, holdout: 0 }, listing()).length, 9);
  });

  it("reads the cost from the cases, so it follows the list of types the app reads", () => {
    const nine = pickTypeCases(listing());
    assert.equal(
      costLine(nine),
      "Up to two calls per readable document and one per other: at most 15 for these 9.",
    );
    assert.match(
      costLine(nine.map((c) => ({ ...c, readable: false }))),
      /at most 9 for these 9/,
    );
  });

  it("takes the cost from the code: the CLI's list gives 15 calls for 9 documents", () => {
    const run = spawnSync(
      process.execPath,
      [
        join(ROOT, "apps/api/node_modules/tsx/dist/cli.mjs"),
        "eval/eval-cli.ts",
        "type-cases-json",
      ],
      { cwd: join(ROOT, "apps/api"), encoding: "utf8" },
    );
    assert.equal(run.status, 0, run.stderr);
    const nine = pickTypeCases(
      /** @type {{ id: string, set: string, expected: string, pdfPath: string, readable: boolean }[]} */ (
        JSON.parse(run.stdout)
      ),
    );
    assert.equal(nine.length, 9);
    assert.equal(nine.filter((c) => c.readable).length, 6);
    assert.match(costLine(nine), /at most 15 for these 9/);
    for (const c of nine) assert.ok(assertAllowedFile(c.pdfPath));
  });

  it("warns of the count, the cost, both limits and the wait, and says documents, not POs", () => {
    const text = typesWarning(
      pickTypeCases(listing()),
      "http://localhost:3000",
    );
    assert.match(text, /9 synthetic documents that are not POs/);
    assert.match(text, /at most 15 for these 9/);
    assert.match(text, /10 an hour and 50 a day/);
    assert.match(text, /wait an hour after any other run/);
    assert.match(text, /AI_DAILY_CALL_LIMIT/);
    assert.match(text, /Type yes/);
    assert.doesNotMatch(text, /synthetic PO documents/);
  });

  it("uploads the three fixtures with the synthetic statement, and their truth files say so", () => {
    for (const stem of ["type-awb", "type-bill-of-lading", "type-other"]) {
      const truth = JSON.parse(
        readFileSync(join(FIXTURES, `${stem}.truth.json`), "utf8"),
      );
      assert.equal(truth.label, "Synthetic demo data");
      assert.ok(assertAllowedFile(join(FIXTURES, `${stem}.pdf`)));
    }
  });
});

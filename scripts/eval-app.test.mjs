import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { createServer } from "node:http";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";

import {
  AppClient,
  appRefusals,
  assertAllowedFile,
  assertAllAllowed,
  chooseCases,
  collect,
  collectTypedFields,
  collectTypes,
  costLine,
  DecisionRefused,
  keptReport,
  limitRefusal,
  undeletedReport,
  parseArgs,
  pickCases,
  pickTypeCases,
  pickTypedCases,
  typedCostLine,
  typedWarning,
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

// The stand-in of the fields-by-type run. It answers as the real routes do
// (documents.controller.ts decideType, type-decision.ts): 400 must_be_chosen
// with the reason in the first detail; 409 stale, not_in_review and
// not_classified; and `fieldsStarted` true only when the document has no
// stored fields yet. A test lists the codes it uses, so a stand-in that drifts
// from them is seen.
function fieldsStandIn() {
  /** @type {{ uploads: string[], deletes: string[], bad: string[], decisions: { id: string, body: Record<string, unknown> }[], requests: number, views: Record<string, number> }} */
  const seen = {
    uploads: [],
    deletes: [],
    bad: [],
    decisions: [],
    requests: 0,
    views: {},
  };
  /** @type {{ storedType: Record<string, string>, mustChoose: Set<string>, alreadyRead: Set<string>, duplicate: Set<string>, failAfterDecision: Set<string>, nullFor: Set<string>, deleteStatus: number, decideStatus: Record<string, number> }} */
  const control = {
    storedType: {},
    mustChoose: new Set(),
    alreadyRead: new Set(),
    duplicate: new Set(),
    failAfterDecision: new Set(),
    nullFor: new Set(),
    deleteStatus: 200,
    decideStatus: {},
  };
  /** @type {Map<string, { name: string, version: number, status: string, polls: number, decided: string | null, readAs: string | null, failed: boolean }>} */
  const docs = new Map();
  const typeOf = (/** @type {string} */ name) =>
    control.storedType[name] ??
    (name.includes("-pl-")
      ? "PACKING_LIST"
      : name.includes("invoice")
        ? "SALES_INVOICE"
        : "PROFORMA_INVOICE");
  const server = createServer((req, res) => {
    /** @param {number} code @param {object} body @param {Record<string, string | string[]>} [headers] */
    const send = (code, body, headers = {}) => {
      res.writeHead(code, { "content-type": "application/json", ...headers });
      res.end(JSON.stringify(body));
    };
    /** @param {number} code @param {string} errorCode @param {string} reason */
    const refuse = (code, errorCode, reason) =>
      send(code, {
        error: {
          code: errorCode,
          message: reason,
          details: [{ path: "documentVersion", message: reason }],
          traceId: "t",
        },
      });
    seen.requests += 1;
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
      if (req.method === "POST" && url === "/api/v1/documents") {
        if (req.headers["x-csrf-token"] !== "csrf-token") seen.bad.push("csrf");
        if (req.headers["x-synthetic-attested"] !== "true")
          seen.bad.push("attested");
        const name = decodeURIComponent(String(req.headers["x-file-name"]));
        seen.uploads.push(name);
        const id = `doc-${String(seen.uploads.length)}`;
        docs.set(id, {
          name,
          version: 1,
          status: "NEEDS_REVIEW",
          polls: 0,
          decided: null,
          readAs: control.alreadyRead.has(name) ? typeOf(name) : null,
          failed: false,
        });
        return send(202, {
          data: {
            id,
            status: "UPLOADED",
            duplicate: control.duplicate.has(name),
          },
        });
      }
      const typeRoute = /^\/api\/v1\/documents\/(doc-\d+)\/type$/.exec(url);
      if (req.method === "PUT" && typeRoute !== null) {
        if (req.headers["x-csrf-token"] !== "csrf-token") seen.bad.push("csrf");
        const id = String(typeRoute[1]);
        const doc = docs.get(id);
        if (doc === undefined) return send(404, {});
        const body = /** @type {Record<string, unknown>} */ (
          JSON.parse(Buffer.concat(chunks).toString("utf8"))
        );
        seen.decisions.push({ id, body });
        const forced = control.decideStatus[doc.name];
        if (forced !== undefined) return refuse(forced, "SERVER", "forced");
        if (doc.status !== "NEEDS_REVIEW")
          return refuse(409, "CONFLICT", "not_in_review");
        if (control.nullFor.has(doc.name))
          return refuse(409, "CONFLICT", "not_classified");
        if (body.action === "confirm" && control.mustChoose.has(doc.name))
          return refuse(400, "VALIDATION_FAILED", "must_be_chosen");
        if (body.documentVersion !== doc.version)
          return refuse(409, "CONFLICT", "stale");
        const decided =
          body.action === "confirm" ? typeOf(doc.name) : String(body.type);
        doc.decided = decided;
        doc.version += 1;
        const starts = doc.readAs === null;
        if (starts) {
          doc.status = "EXTRACTING";
          doc.polls = 0;
          doc.readAs = decided;
          doc.failed = control.failAfterDecision.has(doc.name);
        }
        return send(200, {
          data: {
            documentId: id,
            status: doc.status,
            documentVersion: doc.version,
            classification: { type: decided },
            fieldsStarted: starts,
          },
        });
      }
      const one = /^\/api\/v1\/documents\/(doc-\d+)$/.exec(url);
      if (req.method === "GET" && one !== null) {
        const doc = docs.get(String(one[1]));
        if (doc === undefined) return send(404, {});
        seen.views[String(one[1])] = (seen.views[String(one[1])] ?? 0) + 1;
        if (doc.status === "EXTRACTING") {
          doc.polls += 1;
          if (doc.polls >= 2)
            doc.status = doc.failed ? "FAILED" : "NEEDS_REVIEW";
        }
        return send(200, {
          data: {
            status: doc.status,
            reasonCode: doc.status === "FAILED" ? "provider_failed" : null,
            documentVersion: doc.version,
            fieldsRead: doc.readAs !== null,
            fieldsReadAs: doc.readAs,
            classification: control.nullFor.has(doc.name)
              ? null
              : {
                  type: typeOf(doc.name),
                  confidence: 0.95,
                  uncertain: false,
                  mustBeChosen: control.mustChoose.has(doc.name),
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
      const fieldsRoute = /^\/api\/v1\/documents\/(doc-\d+)\/fields$/.exec(url);
      if (req.method === "GET" && fieldsRoute !== null) {
        const doc = docs.get(String(fieldsRoute[1]));
        // 409 while none are stored, or while the decided type is not the type read.
        // The decision set EXTRACTING and the fields are stored only when it ends.
        if (
          doc === undefined ||
          doc.readAs === null ||
          doc.status === "EXTRACTING"
        )
          return refuse(409, "CONFLICT", "not_read_as_type");
        if (doc.decided !== null && doc.decided !== doc.readAs)
          return refuse(409, "CONFLICT", "not_read_as_type");
        return send(200, {
          data: {
            reader: {
              mock: true,
              model: "mock-po-rules",
              promptVersion: "fields-1",
              readAt: "2026-12-23T00:00:00.000Z",
            },
            fields: [{ id: "currency", value: "USD", confidence: 0.9 }],
          },
        });
      }
      if (req.method === "DELETE") {
        seen.deletes.push(url);
        return send(control.deleteStatus, { data: {} });
      }
      return send(404, {});
    });
  });
  return { server, seen, control };
}

const fieldCases = [
  {
    id: "typed-fields/pi/demo/pi-a",
    type: "PROFORMA_INVOICE",
    pdfPath: join(DEMO, "pi-so-0051.pdf"),
  },
  {
    id: "typed-fields/pl/demo/pl-a",
    type: "PACKING_LIST",
    pdfPath: join(DEMO, "pl-so-0026.pdf"),
  },
];
const piName = "typed-fields-pi-demo-pi-a.pdf";
const plName = "typed-fields-pl-demo-pl-a.pdf";

/** @param {Parameters<typeof collectTypedFields>[1]} cases @param {(c: ReturnType<typeof fieldsStandIn>["control"]) => void} [setup] @param {{ keep?: boolean }} [options] */
async function runTyped(cases, setup = () => {}, options = {}) {
  const stand = fieldsStandIn();
  setup(stand.control);
  try {
    const client = await clientOf(stand.server);
    const out = await collectTypedFields(client, cases, {
      intervalMs: 5,
      ...options,
    });
    return { ...out, seen: stand.seen };
  } finally {
    stand.server.close();
  }
}

describe("pnpm eval:app --fields-by-type decides the type, then reads the stored fields", () => {
  it("confirms the stored type when it is the expected one, waits for the fields, and deletes each upload", async () => {
    const { results, undeleted, kept, seen } = await runTyped(fieldCases);
    assert.deepEqual(
      results.map((r) => [r.caseId, r.error, r.decided, r.storedType]),
      [
        ["typed-fields/pi/demo/pi-a", null, "confirm", "PROFORMA_INVOICE"],
        ["typed-fields/pl/demo/pl-a", null, "confirm", "PACKING_LIST"],
      ],
    );
    assert.deepEqual(results[0]?.fields, [
      { id: "currency", value: "USD", confidence: 0.9 },
    ]);
    assert.deepEqual(results[0]?.reader, {
      mock: true,
      model: "mock-po-rules",
      promptVersion: "fields-1",
    });
    assert.deepEqual(seen.decisions[0]?.body, {
      action: "confirm",
      documentVersion: 1,
    });
    assert.deepEqual(undeleted, []);
    assert.deepEqual(kept, []);
    assert.deepEqual(seen.deletes, [
      "/api/v1/documents/doc-1",
      "/api/v1/documents/doc-2",
    ]);
    assert.deepEqual(seen.bad, []);
    // The wait began after the decision: the first look, then two polls of EXTRACTING.
    assert.equal(seen.views["doc-1"], 3);
  });

  it("changes the type to the expected one when the stored type is wrong, with the version it read", async () => {
    const { results, seen } = await runTyped(fieldCases.slice(0, 1), (c) => {
      c.storedType[piName] = "SALES_INVOICE";
    });
    assert.equal(results[0]?.error, null);
    assert.equal(results[0]?.decided, "change");
    assert.equal(results[0]?.storedType, "SALES_INVOICE");
    assert.deepEqual(seen.decisions[0]?.body, {
      action: "change",
      type: "PROFORMA_INVOICE",
      documentVersion: 1,
    });
  });

  it("sends a change, never a confirm, when the type must be chosen even if it is the expected one", async () => {
    const { results, seen } = await runTyped(fieldCases.slice(1), (c) => {
      c.mustChoose.add(plName);
    });
    assert.equal(results[0]?.error, null);
    assert.equal(results[0]?.decided, "change");
    assert.equal(seen.decisions[0]?.body.action, "change");
  });

  it("lists the codes of a refusal: 409 stale, not_in_review and not_classified, and 400 must_be_chosen", async () => {
    const stand = fieldsStandIn();
    stand.control.mustChoose.add("must.pdf");
    stand.control.nullFor.add("none.pdf");
    try {
      const client = await clientOf(stand.server);
      const pdf = fieldCases[0]?.pdfPath ?? "";
      await client.upload(pdf, "a.pdf");
      await client.upload(pdf, "none.pdf");
      await client.upload(pdf, "must.pdf");
      const asked = async (
        /** @type {string} */ id,
        /** @type {Record<string, unknown>} */ body,
      ) => {
        try {
          await client.decideType(
            id,
            /** @type {Parameters<typeof client.decideType>[1]} */ (body),
          );
          return "ok";
        } catch (error) {
          return error instanceof DecisionRefused
            ? `${String(error.status)} ${error.reason}`
            : "other";
        }
      };
      assert.equal(
        await asked("doc-1", { action: "confirm", documentVersion: 7 }),
        "409 stale",
      );
      assert.equal(
        await asked("doc-2", { action: "confirm", documentVersion: 1 }),
        "409 not_classified",
      );
      assert.equal(
        await asked("doc-3", { action: "confirm", documentVersion: 1 }),
        "400 must_be_chosen",
      );
      assert.equal(
        await asked("doc-1", { action: "confirm", documentVersion: 1 }),
        "ok",
      );
      // Decided and now EXTRACTING: a second decision is not in review.
      assert.equal(
        await asked("doc-1", {
          action: "change",
          type: "PACKING_LIST",
          documentVersion: 2,
        }),
        "409 not_in_review",
      );
    } finally {
      stand.server.close();
    }
  });

  it("makes a refused decision an error result with the status and reason, and still deletes the upload", async () => {
    const { results, seen } = await runTyped(fieldCases.slice(0, 1), (c) => {
      c.decideStatus[piName] = 409;
    });
    assert.match(String(results[0]?.error), /refused \(409 forced\)/);
    assert.deepEqual(results[0]?.fields, []);
    assert.deepEqual(seen.deletes, ["/api/v1/documents/doc-1"]);
  });

  it("makes a document that FAILED after the decision an error result with its reason", async () => {
    const { results } = await runTyped(fieldCases.slice(0, 1), (c) => {
      c.failAfterDecision.add(piName);
    });
    assert.equal(results[0]?.decided, "confirm");
    assert.match(
      String(results[0]?.error),
      /the document ended FAILED \(provider_failed\)/,
    );
    assert.deepEqual(results[0]?.fields, []);
  });

  it("does not wait for a change when fieldsStarted is false, and reads a wrong readable type whose fields were already read as an error, never an empty list", async () => {
    const { results, seen } = await runTyped(fieldCases.slice(0, 1), (c) => {
      c.storedType[piName] = "SALES_INVOICE";
      c.alreadyRead.add(piName);
    });
    assert.equal(results[0]?.decided, "change");
    assert.match(
      String(results[0]?.error),
      /the fields were read as SALES_INVOICE, not as PROFORMA_INVOICE/,
    );
    assert.deepEqual(results[0]?.fields, []);
    assert.deepEqual(seen.deletes, ["/api/v1/documents/doc-1"]);
    // One look at the document, and no wait for a change that will not come.
    assert.equal(seen.views["doc-1"], 1);
  });

  it("turns a 409 of the fields route into an error, never an empty list", async () => {
    const stand = fieldsStandIn();
    try {
      const client = await clientOf(stand.server);
      await client.upload(fieldCases[0]?.pdfPath ?? "", piName);
      await assert.rejects(
        () => client.fields("doc-1"),
        /could not be read \(409\)/,
      );
    } finally {
      stand.server.close();
    }
  });

  it("reads the fields of a repeat as they are when fieldsStarted is false and the type is the right one", async () => {
    const { results } = await runTyped(fieldCases.slice(0, 1), (c) => {
      c.alreadyRead.add(piName);
    });
    assert.equal(results[0]?.error, null);
    assert.equal(results[0]?.fields.length, 1);
  });

  it("records a duplicate upload as an error result and decides nothing", async () => {
    const { results, seen } = await runTyped(fieldCases.slice(0, 1), (c) => {
      c.duplicate.add(piName);
    });
    assert.match(
      String(results[0]?.error),
      /is a duplicate of an earlier upload/,
    );
    assert.equal(seen.decisions.length, 0);
  });

  it("records an error when the app stored no type", async () => {
    const { results } = await runTyped(fieldCases.slice(0, 1), (c) => {
      c.nullFor.add(piName);
    });
    assert.equal(results[0]?.storedType, null);
    assert.match(String(results[0]?.error), /not_classified/);
  });

  it("lists a delete the app refused with 403, and with 409, and counts a 200 as deleted", async () => {
    for (const status of [403, 409]) {
      const { undeleted } = await runTyped(fieldCases, (c) => {
        c.deleteStatus = status;
      });
      assert.deepEqual(
        undeleted.map((u) => [u.caseId, u.status]),
        [
          ["typed-fields/pi/demo/pi-a", status],
          ["typed-fields/pl/demo/pl-a", status],
        ],
      );
    }
    assert.deepEqual((await runTyped(fieldCases)).undeleted, []);
  });

  it("keeps the uploads with --keep, deletes none, and says so", async () => {
    assert.equal(parseArgs(["--fields-by-type", "--keep"]).keep, true);
    const { seen, kept, undeleted } = await runTyped(fieldCases, () => {}, {
      keep: true,
    });
    assert.deepEqual(seen.deletes, []);
    assert.deepEqual(undeleted, []);
    assert.equal(kept.length, 2);
    assert.match(
      keptReport(kept).join("\n"),
      /--keep: 2 upload\(s\) were kept/,
    );
  });

  it("deletes the upload of a run that stopped after its first upload", async () => {
    // The second upload is refused with a 500, so the run ends in the middle.
    const stand = fieldsStandIn();
    const real = stand.server.listeners("request")[0];
    stand.server.removeAllListeners("request");
    let posts = 0;
    stand.server.on("request", (req, res) => {
      if (req.method === "POST" && req.url === "/api/v1/documents") {
        posts += 1;
        if (posts === 2) {
          req.resume();
          res.writeHead(500, { "content-type": "application/json" });
          res.end("{}");
          return;
        }
      }
      /** @type {(req: unknown, res: unknown) => void} */ (real)(req, res);
    });
    try {
      const client = await clientOf(stand.server);
      const { results } = await collectTypedFields(client, fieldCases, {
        intervalMs: 5,
      });
      assert.equal(results[0]?.error, null);
      assert.match(String(results[1]?.error), /was refused \(500\)/);
      assert.deepEqual(stand.seen.deletes, ["/api/v1/documents/doc-1"]);
    } finally {
      stand.server.close();
    }
  });

  it("deletes an upload whose decision then threw, because it is listed the moment it is uploaded", async () => {
    const { seen } = await runTyped(fieldCases.slice(0, 1), (c) => {
      c.decideStatus[piName] = 500;
    });
    assert.deepEqual(seen.deletes, ["/api/v1/documents/doc-1"]);
  });
});

describe("pnpm eval:app --fields-by-type refuses and counts", () => {
  it("is refused with --holdout and with --types, in either order", () => {
    for (const argv of [
      ["--fields-by-type", "--holdout", "4"],
      ["--holdout", "0", "--fields-by-type"],
    ]) {
      assert.throws(
        () => parseArgs(argv),
        /--fields-by-type cannot be combined with --holdout/,
      );
    }
    for (const argv of [
      ["--fields-by-type", "--types"],
      ["--types", "--fields-by-type"],
    ]) {
      assert.throws(() => parseArgs(argv), /cannot be combined with --types/);
    }
    assert.equal(parseArgs(["--fields-by-type"]).fieldsByType, true);
    assert.equal(parseArgs([]).fieldsByType, false);
  });

  it("picks the six demo documents and nothing of the hold-out or the Chromium pages", () => {
    const row = (/** @type {string} */ id, /** @type {string} */ set) => ({
      id,
      set,
      type: "PACKING_LIST",
      pdfPath: "p",
      readable: true,
    });
    const all = [
      ...Array.from({ length: 6 }, (_, i) => row(`d${String(i)}`, "demo")),
      ...Array.from({ length: 15 }, (_, i) => row(`h${String(i)}`, "holdout")),
      row("c", "chromium"),
    ];
    assert.equal(pickTypedCases(all).length, 6);
    assert.ok(pickTypedCases(all).every((c) => c.set === "demo"));
    assert.equal(
      chooseCases(
        { types: false, holdout: 0, fieldsByType: true },
        all.map((c) => ({ ...c, layout: "x" })),
      ).length,
      6,
    );
  });

  it("holds the run to the limit of 10 by the one check", () => {
    const eleven = Array.from({ length: 11 }, (_, i) => ({
      id: `d${String(i)}`,
      set: "demo",
      layout: "x",
      pdfPath: "p",
    }));
    assert.throws(
      () =>
        chooseCases({ types: false, holdout: 0, fieldsByType: true }, eleven),
      /11 documents is over the app's limit of 10 uploads an hour\.$/,
    );
  });

  it("takes the cases and the cost from the CLI: six demo documents, 12 calls", () => {
    const list = (/** @type {string} */ command) =>
      spawnSync(
        process.execPath,
        [
          join(ROOT, "apps/api/node_modules/tsx/dist/cli.mjs"),
          "eval/eval-cli.ts",
          command,
        ],
        { cwd: join(ROOT, "apps/api"), encoding: "utf8" },
      );
    const run = list("typed-cases-json");
    assert.equal(run.status, 0, run.stderr);
    /** @type {{ id: string, set: string, type: string, pdfPath: string, readable: boolean }[]} */
    const all = JSON.parse(run.stdout);
    assert.deepEqual(Object.keys(all[0] ?? {}).sort(), [
      "id",
      "pdfPath",
      "readable",
      "set",
      "type",
    ]);
    assert.ok(all.every((c) => c.id.startsWith("typed-fields/")));
    const six = pickTypedCases(all);
    assert.equal(six.length, 6);
    assert.equal(six.filter((c) => c.readable).length, 6);
    assert.match(typedCostLine(six), /at most 12 for these 6/);
    for (const c of six) assert.ok(assertAllowedFile(c.pdfPath));
    // The two older listings are as they were.
    assert.deepEqual(
      Object.keys(JSON.parse(list("cases-json").stdout)[0]).sort(),
      ["id", "layout", "pdfPath", "set"],
    );
    assert.deepEqual(
      Object.keys(JSON.parse(list("type-cases-json").stdout)[0]).sort(),
      ["expected", "id", "layout", "pdfPath", "readable", "set"],
    );
  });

  it("warns of the count, the two calls each, both limits and the ceiling", () => {
    const text = typedWarning(
      Array.from({ length: 6 }, () => ({ readable: true })),
      "http://localhost:3000",
    );
    assert.match(text, /6 synthetic documents that are not POs/);
    assert.match(text, /at most 12 for these 6/);
    assert.match(text, /10 an hour and 50 a day/);
    assert.match(text, /AI_DAILY_CALL_LIMIT/);
    assert.match(text, /Type yes/);
  });

  it("refuses a path outside the three folders before any request is sent", () => {
    assert.throws(
      () => assertAllAllowed([{ pdfPath: join(ROOT, "package.json") }]),
      /Refused/,
    );
    assert.throws(
      () =>
        assertAllAllowed([
          { pdfPath: join(DEMO, "pi-so-0051.pdf") },
          { pdfPath: join(ROOT, "package.json") },
        ]),
      /Refused/,
    );
    assert.doesNotThrow(() =>
      assertAllAllowed([{ pdfPath: join(DEMO, "pi-so-0051.pdf") }]),
    );
  });

  it("sends no upload for a bad path inside the run either", async () => {
    const { results, seen } = await runTyped([
      {
        id: "typed-fields/pi/demo/x",
        type: "PROFORMA_INVOICE",
        pdfPath: join(ROOT, "package.json"),
      },
    ]);
    assert.match(String(results[0]?.error), /Refused/);
    assert.deepEqual(seen.uploads, []);
  });
});

/**
 * Runs the real script, as the person would, against a stand-in. It is async
 * because the stand-in lives in this process.
 *
 * @param {string[]} argv @param {Record<string, string>} env @param {string} input
 * @returns {Promise<{ status: number | null, out: string, err: string }>}
 */
function runScript(argv, env, input) {
  return new Promise((done) => {
    const child = spawn(
      process.execPath,
      [join(ROOT, "scripts/eval-app.mjs"), ...argv],
      { env: { ...process.env, CI: "", ...env }, cwd: ROOT },
    );
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += String(d)));
    child.stderr.on("data", (d) => (err += String(d)));
    child.on("close", (status) => done({ status, out, err }));
    child.stdin.end(input);
  });
}

/** @param {ReturnType<typeof fieldsStandIn>["server"]} server */
async function listenOn(server) {
  await new Promise((r) => server.listen(0, "127.0.0.1", () => r(undefined)));
  const address = server.address();
  return address !== null && typeof address === "object" ? address.port : 0;
}

describe("pnpm eval:app --fields-by-type through main()", () => {
  it("is refused when CI is set, before anything is sent", async () => {
    const stand = fieldsStandIn();
    const port = await listenOn(stand.server);
    try {
      const run = await runScript(
        ["--fields-by-type", "--api", `http://127.0.0.1:${String(port)}`],
        { CI: "true" },
        "yes\n",
      );
      assert.equal(run.status, 1);
      assert.match(run.err, /never in CI/);
      assert.equal(stand.seen.requests, 0);
    } finally {
      stand.server.close();
    }
  });

  it("sends nothing unless the answer is exactly yes", async () => {
    const stand = fieldsStandIn();
    const port = await listenOn(stand.server);
    try {
      for (const answer of ["no\n", "\n", "y\n", "yes please\n"]) {
        const run = await runScript(
          ["--fields-by-type", "--api", `http://127.0.0.1:${String(port)}`],
          {},
          answer,
        );
        assert.equal(run.status, 1, answer);
        assert.match(run.out, /6 synthetic documents that are not POs/);
        assert.match(run.out, /Nothing was sent\./);
      }
      assert.equal(stand.seen.requests, 0);
    } finally {
      stand.server.close();
    }
  });

  it("refuses --types with it and sends nothing", async () => {
    const run = await runScript(["--fields-by-type", "--types"], {}, "yes\n");
    assert.notEqual(run.status, 0);
    assert.match(run.err, /cannot be combined with --types/);
  });
});

describe("pnpm eval:app --fields-by-type scores and writes its report", () => {
  it("writes its own report, keeps no run file, and exits 1 when every document is an error", () => {
    const dir = mkdtempSync(join(tmpdir(), "eval-typed-app-"));
    try {
      const tsx = join(ROOT, "apps/api/node_modules/tsx/dist/cli.mjs");
      const cwd = join(ROOT, "apps/api");
      const listed = spawnSync(
        process.execPath,
        [tsx, "eval/eval-cli.ts", "typed-cases-json"],
        { cwd, encoding: "utf8" },
      );
      /** @type {{ id: string, set: string }[]} */
      const listing = JSON.parse(listed.stdout);
      const asked = pickTypedCases(listing).map((c) => c.id);
      const file = join(dir, "app-fields-by-type.json");
      writeFileSync(
        file,
        JSON.stringify({
          asked,
          results: asked.map((caseId) => ({
            caseId,
            error: "the document ended FAILED (provider_failed)",
            decided: "change",
            storedType: "OTHER",
            reader: null,
            fields: [],
          })),
        }),
      );
      const scored = spawnSync(
        process.execPath,
        [tsx, "eval/eval-cli.ts", "score-app-typed-fields", file, dir],
        { cwd, encoding: "utf8" },
      );
      assert.equal(scored.status, 1, scored.stderr);
      const report = readFileSync(
        join(dir, "app-fields-by-type-report.md"),
        "utf8",
      );
      assert.match(
        report,
        /PI gate: FAIL[\s\S]*Invoice gate: FAIL[\s\S]*Packing list gate: FAIL/,
      );
      assert.equal(existsSync(join(dir, "app-runs")), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

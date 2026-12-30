import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkStack, readArgs, webPort } from "./stack-smoke.mjs";

const APP_POLICY = "default-src 'self'; script-src 'self'";
const API_POLICY =
  "default-src 'none';frame-ancestors 'none';base-uri 'none';form-action 'none'";
const INDEX = `<div id="root"></div><script src="/assets/index-abc.js"></script>`;

/** @typedef {Record<string, (init?: RequestInit) => Response>} Routes */

/**
 * What the sign-in page is offered. A demo account carries an id once it is seeded.
 *
 * @param {{ role: string, userId?: string }[]} demoRoles
 */
const options = (demoRoles) =>
  new Response(JSON.stringify({ data: { demoMode: true, demoRoles } }));

/** An answer of the API for a path that does not exist, as Swagger's is when it is off. */
const notFound = () =>
  new Response(JSON.stringify({ error: { code: "NOT_FOUND" } }), {
    status: 404,
  });

/** What a new server answers before the seed is run. */
const EMPTY = {
  "/api/v1/auth/options": () => options([{ role: "SUPPORT" }]),
  "/api/v1/auth/demo-login": () => new Response("{}", { status: 401 }),
};

/**
 * A stack that does everything right, with `broken` swapped in per path.
 *
 * @param {Routes} [broken]
 * @returns {import("./stack-smoke.mjs").Get}
 */
function stack(broken = {}) {
  const staticHeaders = {
    "content-security-policy": APP_POLICY,
    "x-content-type-options": "nosniff",
    "permissions-policy": "camera=(), microphone=(self), geolocation=()",
    "cache-control": "no-cache",
  };
  /** @type {Routes} */
  const routes = {
    "/healthz": () => new Response("ok"),
    "/": () => new Response(INDEX, { headers: staticHeaders }),
    "/tracker/orders/does-not-matter": () => new Response(INDEX),
    "/assets/index-abc.js": () =>
      new Response("js", {
        headers: {
          ...staticHeaders,
          "cache-control": "public, max-age=31536000, immutable",
        },
      }),
    "/assets/not-a-file.js": () =>
      new Response("", {
        status: 404,
        headers: { "cache-control": "no-cache" },
      }),
    "/api/v1/auth/me": (init) =>
      new Headers(init?.headers).has("cookie")
        ? new Response(JSON.stringify({ data: { role: "SUPPORT" } }))
        : new Response(
            JSON.stringify({ error: { traceId: "stack-smoke-1" } }),
            {
              status: 401,
              headers: {
                "content-security-policy": API_POLICY,
                "x-content-type-options": "nosniff",
                "x-request-id": "stack-smoke-1",
              },
            },
          ),
    "/api/docs": () => new Response("swagger"),
    "/api/v1/auth/options": () => options([{ role: "SUPPORT", userId: "u1" }]),
    "/api/v1/auth/demo-login": () =>
      new Response("{}", { headers: { "set-cookie": "a=1; HttpOnly" } }),
    ...broken,
  };
  return (url, init) => {
    const route = routes[new URL(url).pathname];
    assert.ok(route, url);
    return Promise.resolve(route(init));
  };
}

/**
 * @param {Routes} [broken]
 * @param {import("./stack-smoke.mjs").Expected} [expected]
 */
async function problems(broken, expected) {
  const results = await checkStack(
    "http://stack.test",
    stack(broken),
    expected,
  );
  return results.filter(({ problem }) => problem !== null);
}

describe("stack smoke", () => {
  it("passes a stack that does everything right", async () => {
    assert.deepEqual(await problems(), []);
  });

  // Real nginx puts the upstream header first and add_header after it, so the
  // fakes below keep that order: a check that only looks at the start passes them.
  it("fails when nginx adds its policy after the API's, as it really does", async () => {
    const failed = await problems({
      "/api/v1/auth/me": () =>
        new Response(JSON.stringify({ error: {} }), {
          status: 401,
          headers: {
            "content-security-policy": `${API_POLICY}, ${APP_POLICY}`,
            "x-content-type-options": "nosniff",
          },
        }),
    });
    assert.match(failed[0]?.name ?? "", /only the API's own policy/);
    assert.match(failed[0]?.problem ?? "", /CSP is/);
  });

  it("fails when nginx repeats X-Content-Type-Options on an API answer", async () => {
    const failed = await problems({
      "/api/v1/auth/me": () =>
        new Response(JSON.stringify({ error: {} }), {
          status: 401,
          headers: {
            "content-security-policy": API_POLICY,
            "x-content-type-options": "nosniff, nosniff",
          },
        }),
    });
    assert.match(failed[0]?.problem ?? "", /X-Content-Type-Options/);
  });

  it("fails when the page's Permissions-Policy blocks the microphone, which Spark's dictation needs", async () => {
    const failed = await problems({
      "/": () =>
        new Response(INDEX, {
          headers: {
            "content-security-policy": APP_POLICY,
            "x-content-type-options": "nosniff",
            "permissions-policy": "camera=(), microphone=(), geolocation=()",
            "cache-control": "no-cache",
          },
        }),
    });
    assert.match(failed[0]?.problem ?? "", /microphone must be allowed/);
  });

  it("fails when the page's Permissions-Policy opens the camera as well as the microphone", async () => {
    const failed = await problems({
      "/": () =>
        new Response(INDEX, {
          headers: {
            "content-security-policy": APP_POLICY,
            "x-content-type-options": "nosniff",
            "permissions-policy":
              "camera=(self), microphone=(self), geolocation=()",
            "cache-control": "no-cache",
          },
        }),
    });
    assert.match(failed[0]?.problem ?? "", /camera and the location/);
  });

  it("fails when nginx adds a header the API never sends", async () => {
    const failed = await problems({
      "/api/v1/auth/me": () =>
        new Response(JSON.stringify({ error: {} }), {
          status: 401,
          headers: {
            "content-security-policy": API_POLICY,
            "x-content-type-options": "nosniff",
            "permissions-policy": "camera=()",
          },
        }),
    });
    assert.match(failed[0]?.problem ?? "", /Permissions-Policy/);
  });

  it("fails when a missing hashed file is cached for a year", async () => {
    const failed = await problems({
      "/assets/not-a-file.js": () =>
        new Response("", {
          status: 404,
          headers: { "cache-control": "public, max-age=31536000, immutable" },
        }),
    });
    assert.match(failed[0]?.name ?? "", /missing hashed file/);
    assert.match(failed[0]?.problem ?? "", /404 is cached/);
  });

  it("fails when a deep link is a 404 instead of the app", async () => {
    const failed = await problems({
      "/tracker/orders/does-not-matter": () =>
        new Response("", { status: 404 }),
    });
    assert.match(failed[0]?.name ?? "", /deep link/);
  });

  it("fails when a location loses the security headers", async () => {
    const failed = await problems({
      "/assets/index-abc.js": () =>
        new Response("js", {
          headers: { "cache-control": "max-age=31536000, immutable" },
        }),
    });
    assert.match(failed[0]?.name ?? "", /hashed file/);
  });

  it("fails when a missing script comes back as the app", async () => {
    const failed = await problems({
      "/assets/not-a-file.js": () => new Response(INDEX),
    });
    assert.match(failed[0]?.name ?? "", /missing hashed file/);
  });

  describe("a live site, where Swagger is off", () => {
    const closed = { "/api/docs": notFound, "/api/docs-json": notFound };

    it("passes when Swagger is closed", async () => {
      assert.deepEqual(await problems(closed, { swagger: "off" }), []);
    });

    it("fails when the page or the document of Swagger still opens", async () => {
      for (const open of ["/api/docs", "/api/docs-json"]) {
        const failed = await problems(
          { ...closed, [open]: () => new Response("swagger") },
          { swagger: "off" },
        );
        assert.equal(failed.length, 1);
        assert.match(failed[0]?.problem ?? "", /answers 200/);
        assert.ok(failed[0]?.problem?.startsWith(open));
      }
    });

    it("fails when the 404 is not the API's own, so the path never reached it", async () => {
      const failed = await problems(
        { ...closed, "/api/docs": () => new Response("no", { status: 404 }) },
        { swagger: "off" },
      );
      assert.equal(failed.length, 1);
    });
  });

  describe("a database with no demo users yet", () => {
    it("fails, and says to run the seed", async () => {
      const failed = await problems(EMPTY);
      assert.equal(failed.length, 1);
      assert.match(failed[0]?.problem ?? "", /run the seed/);
    });

    it("is a note and no failure on a first release", async () => {
      const results = await checkStack("http://stack.test", stack(EMPTY), {
        mayBeEmpty: true,
      });
      assert.deepEqual(
        results.filter(({ problem }) => problem !== null),
        [],
      );
      const notes = results.filter(({ note }) => note !== null);
      assert.equal(notes.length, 1);
      assert.match(notes[0]?.note ?? "", /run the seed/);
    });

    it("still fails on a first release when the users are there and cannot sign in", async () => {
      const failed = await problems(
        {
          "/api/v1/auth/demo-login": () => new Response("{}", { status: 500 }),
        },
        { mayBeEmpty: true },
      );
      assert.match(failed[0]?.problem ?? "", /sign-in status 500/);
    });
  });

  describe("the arguments", () => {
    it("takes the address and what to expect, in any order", () => {
      assert.deepEqual(readArgs([]), { base: undefined, expected: {} });
      assert.deepEqual(readArgs(["https://a.test"]), {
        base: "https://a.test",
        expected: {},
      });
      assert.deepEqual(
        readArgs(["--swagger-off", "https://a.test", "--may-be-empty"]),
        {
          base: "https://a.test",
          expected: { swagger: "off", mayBeEmpty: true },
        },
      );
    });

    it("refuses a flag it does not know, so a typing slip cannot loosen a check", () => {
      assert.throws(() => readArgs(["--swagger"]), /--swagger/);
      assert.throws(() => readArgs(["a", "b"]), /one address/);
    });
  });

  it("reports a stack that cannot be reached, for every check", async () => {
    const results = await checkStack("http://stack.test", () =>
      Promise.reject(new Error("connection refused")),
    );
    assert.equal(results.filter(({ problem }) => problem).length, 8);
  });

  describe("the port", () => {
    it("takes the shell first", () => {
      assert.equal(
        webPort({ STACK_WEB_PORT: "9001" }, () => "STACK_WEB_PORT=9002\n"),
        "9001",
      );
    });

    it("reads the root .env when the shell sets nothing", () => {
      const env =
        "POSTGRES_PORT=5432\n  STACK_WEB_PORT = '9002' \nWEB_PORT=1\n";
      assert.equal(
        webPort({}, () => env),
        "9002",
      );
    });

    it("ignores a trailing comment, as compose does", () => {
      assert.equal(
        webPort({}, () => "STACK_WEB_PORT=7380 # moved\n"),
        "7380",
      );
      assert.equal(
        webPort({}, () => 'STACK_WEB_PORT="7381"  # moved\n'),
        "7381",
      );
    });

    it("falls back to 8080 with no file, no line or a bad value", () => {
      const absent = () => {
        throw new Error("ENOENT");
      };
      assert.equal(webPort({}, absent), "8080");
      assert.equal(
        webPort({}, () => "POSTGRES_PORT=1\n"),
        "8080",
      );
      assert.equal(
        webPort({}, () => "STACK_WEB_PORT=abc\n"),
        "8080",
      );
      assert.equal(
        webPort({}, () => "# STACK_WEB_PORT=9002\n"),
        "8080",
      );
    });
  });
});

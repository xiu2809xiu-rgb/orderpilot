import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { check, judge, lastNight } from "./check-demo-reset.mjs";

/** @param {string} time */
const at = (time) => new Date(time);

describe("lastNight", () => {
  for (const [now, night] of [
    // The workflow's own time, 04:20 in Singapore, and a run that GitHub starts late.
    ["2026-12-30T20:20:00Z", "2026-12-30T19:00:00.000Z"],
    ["2026-12-30T23:59:00Z", "2026-12-30T19:00:00.000Z"],
    ["2026-12-31T00:30:00Z", "2026-12-30T19:00:00.000Z"],
    // By hand, while the night's own reset may still be waiting or at work.
    ["2026-12-30T18:59:00Z", "2026-12-29T19:00:00.000Z"],
    ["2026-12-30T20:09:59Z", "2026-12-29T19:00:00.000Z"],
    ["2026-12-30T20:10:00Z", "2026-12-30T19:00:00.000Z"],
    ["2027-01-01T01:00:00Z", "2026-12-31T19:00:00.000Z"],
  ]) {
    it(`is ${String(night)} at ${String(now)}`, () => {
      assert.equal(lastNight(at(String(now))).toISOString(), night);
    });
  }
});

describe("judge", () => {
  const NOW = at("2026-12-30T20:20:00Z");

  it("is content with a reset of the night, also after a wait for a release", () => {
    for (const time of ["2026-12-30T19:31:07.000Z", "2026-12-30T20:03:00.000Z"])
      assert.equal(judge(time, NOW).fine, true, time);
    assert.equal(
      judge("2026-12-30T19:31:07.000Z", NOW).words,
      "The demo was last reset on 31 Dec 2026, 03:31 in Singapore.",
    );
  });

  it("sees a night without one, although the last is under 25 hours old", () => {
    const { fine, words } = judge("2026-12-29T19:31:07.000Z", NOW);
    assert.equal(fine, false);
    assert.equal(
      words,
      "The demo was last reset on 30 Dec 2026, 03:31 in Singapore. Nothing since 31 Dec 2026, 03:00: that night has no reset, and maybe no backup.",
    );
  });

  it("does not take a reset by hand on the day before for the night's own", () => {
    assert.equal(judge("2026-12-30T15:00:00.000Z", NOW).fine, false);
  });

  it("says that a demo was never reset, also when the time cannot be read", () => {
    for (const value of [undefined, null, "", "last night", 1767123067000]) {
      assert.deepEqual(judge(value, NOW), {
        fine: false,
        words: "The demo has never been reset.",
      });
    }
  });
});

describe("check", () => {
  /** @param {(Response | Error)[]} answers */
  const world = (answers) => {
    /** @type {string[]} */
    const asked = [];
    /** What was done, in its order: a question, or a wait that is over. @type {string[]} */
    const done = [];
    return {
      asked,
      done,
      get: (/** @type {string} */ url) => {
        asked.push(url);
        done.push("asked");
        const answer = answers[Math.min(asked.length, answers.length) - 1];
        return answer instanceof Error || answer === undefined
          ? Promise.reject(answer ?? new Error("no answer"))
          : Promise.resolve(answer);
      },
      wait: async (/** @type {number} */ ms) => {
        await new Promise((resolve) => setImmediate(resolve));
        done.push(`waited ${String(ms)}`);
      },
      now: () => at("2026-12-30T20:20:00Z"),
    };
  };
  const options = (/** @type {object} */ data) =>
    new Response(JSON.stringify({ data: { demoMode: true, ...data } }));

  it("asks the site once when it answers", async () => {
    const one = world([options({ demoResetAt: "2026-12-30T19:31:00.000Z" })]);
    assert.equal((await check("https://example.test/", one)).fine, true);
    assert.deepEqual(one.asked, ["https://example.test/api/v1/auth/options"]);
    assert.deepEqual(one.done, ["asked"]);
  });

  it("asks again while the server restarts", async () => {
    const one = world([
      new Response("", { status: 502 }),
      new Error("fetch failed"),
      options({ demoResetAt: "2026-12-30T19:31:00.000Z" }),
    ]);
    assert.equal((await check("https://example.test", one)).fine, true);
    assert.deepEqual(one.done, [
      "asked",
      "waited 20000",
      "asked",
      "waited 20000",
      "asked",
    ]);
  });

  it("is not content with a site that says nothing about it", async () => {
    const one = world([options({})]);
    assert.deepEqual(await check("https://example.test", one), {
      fine: false,
      words: "The demo has never been reset.",
    });
  });

  for (const [answer, words] of [
    [new Response("", { status: 502 }), "it answered 502"],
    [new Error("fetch failed"), "fetch failed"],
  ]) {
    it(`gives up on a site that stays away, and says why: ${String(words)}`, async () => {
      const one = world([/** @type {Response | Error} */ (answer)]);
      assert.deepEqual(await check("https://example.test", one), {
        fine: false,
        words: `https://example.test/api/v1/auth/options cannot be read: ${String(words)}.`,
      });
      assert.equal(one.asked.length, 6);
    });
  }
});

describe("as the workflow runs it", () => {
  /** @param {string[]} args */
  const run = async (...args) => {
    const script = fileURLToPath(
      new URL("check-demo-reset.mjs", import.meta.url),
    );
    const child = spawn(process.execPath, [script, ...args]);
    let said = "";
    child.stdout.on("data", (words) => (said += `out: ${String(words)}`));
    child.stderr.on("data", (words) => (said += `err: ${String(words)}`));
    const [code] = await once(child, "close");
    return { code, said };
  };

  for (const [what, demoResetAt, code, words] of [
    [
      "ends well after a night with a reset",
      new Date().toISOString(),
      0,
      /^out: The demo was last reset on /,
    ],
    [
      "ends red without one, and says where to read on",
      undefined,
      1,
      /^err: The demo has never been reset\. Where to look: docs\/deploy\.md/,
    ],
  ]) {
    it(String(what), async () => {
      const site = createServer((_asked, answer) => {
        answer.end(JSON.stringify({ data: { demoResetAt } }));
      });
      await new Promise((resolve) => {
        site.listen(0, "127.0.0.1", () => resolve(undefined));
      });
      const address = site.address();
      assert.ok(address !== null && typeof address === "object");
      const done = await run(`http://127.0.0.1:${String(address.port)}`);
      site.close();
      assert.equal(done.code, code, done.said);
      assert.match(done.said, /** @type {RegExp} */ (words));
    });
  }

  it("wants an address", async () => {
    const done = await run();
    assert.equal(done.code, 2);
    assert.match(done.said, /^err: Usage:/);
  });
});

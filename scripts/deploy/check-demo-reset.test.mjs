import assert from "node:assert/strict";
import { describe, it } from "node:test";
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
    /** @type {number[]} */
    const waited = [];
    return {
      asked,
      waited,
      get: (/** @type {string} */ url) => {
        asked.push(url);
        const answer = answers[Math.min(asked.length, answers.length) - 1];
        return answer instanceof Error || answer === undefined
          ? Promise.reject(answer ?? new Error("no answer"))
          : Promise.resolve(answer);
      },
      wait: (/** @type {number} */ ms) => Promise.resolve(waited.push(ms)),
      now: () => at("2026-12-30T20:20:00Z"),
    };
  };
  const options = (/** @type {object} */ data) =>
    new Response(JSON.stringify({ data: { demoMode: true, ...data } }));

  it("asks the site once when it answers", async () => {
    const one = world([options({ demoResetAt: "2026-12-30T19:31:00.000Z" })]);
    assert.equal((await check("https://example.test/", one)).fine, true);
    assert.deepEqual(one.asked, ["https://example.test/api/v1/auth/options"]);
    assert.deepEqual(one.waited, []);
  });

  it("asks again while the server restarts", async () => {
    const one = world([
      new Response("", { status: 502 }),
      new Error("fetch failed"),
      options({ demoResetAt: "2026-12-30T19:31:00.000Z" }),
    ]);
    assert.equal((await check("https://example.test", one)).fine, true);
    assert.deepEqual(one.waited, [20_000, 20_000]);
  });

  it("is not content with a site that says nothing about it", async () => {
    const one = world([options({})]);
    assert.deepEqual(await check("https://example.test", one), {
      fine: false,
      words: "The demo has never been reset.",
    });
  });

  it("gives up on a site that stays away, and says what it answered", async () => {
    const one = world([new Response("", { status: 502 })]);
    assert.deepEqual(await check("https://example.test", one), {
      fine: false,
      words:
        "https://example.test/api/v1/auth/options cannot be read: it answered 502.",
    });
    assert.equal(one.asked.length, 6);
  });
});

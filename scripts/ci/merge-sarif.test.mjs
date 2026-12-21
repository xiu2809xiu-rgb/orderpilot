// The merge decides what code scanning sees of the image scans: a result whose rule
// is lost, or a ruleIndex left pointing into another file's rules, would show a
// finding against the wrong advisory.

import assert from "node:assert/strict";
import { test } from "node:test";

import { mergeSarif } from "./merge-sarif.mjs";

/**
 * @param {string} image
 * @param {string[]} ids
 */
const report = (image, ids) => ({
  version: "2.1.0",
  $schema: "https://json.schemastore.org/sarif-2.1.0.json",
  runs: [
    {
      tool: {
        driver: {
          name: "Trivy",
          rules: ids.map((id) => ({ id, shortDescription: { text: id } })),
        },
      },
      results: ids.map((id, index) => ({
        ruleId: id,
        ruleIndex: index,
        message: { text: `${id} in ${image}` },
      })),
    },
  ],
});

test("the reports of several images become one run, with every result and each rule once", () => {
  const merged = mergeSarif(
    [report("redis", ["CVE-1", "CVE-2"]), report("caddy", ["CVE-2", "CVE-3"])],
    "trivy-pulled-images",
  );
  assert.equal(merged.runs.length, 1);
  const [run] = merged.runs;
  assert.deepEqual(
    run?.tool.driver.rules?.map((rule) => rule.id),
    ["CVE-1", "CVE-2", "CVE-3"],
  );
  assert.deepEqual(
    run?.results?.map((result) => result.message),
    [
      { text: "CVE-1 in redis" },
      { text: "CVE-2 in redis" },
      { text: "CVE-2 in caddy" },
      { text: "CVE-3 in caddy" },
    ],
  );
  assert.equal(run?.tool.driver.name, "Trivy");
  assert.equal(merged.version, "2.1.0");
});

test("a result keeps its rule id and loses the index into its own file's rules", () => {
  const merged = mergeSarif(
    [report("redis", ["CVE-1"]), report("caddy", ["CVE-9"])],
    "c",
  );
  for (const result of merged.runs[0]?.results ?? []) {
    assert.equal("ruleIndex" in result, false);
    assert.match(String(result.ruleId), /^CVE-/);
  }
});

test("the run carries the job's one category, so each upload replaces the last", () => {
  const merged = mergeSarif([report("redis", [])], "trivy-built-images");
  assert.deepEqual(merged.runs[0]?.automationDetails, {
    id: "trivy-built-images/",
  });
  assert.deepEqual(merged.runs[0]?.results, []);
});

test("nothing to merge is an error, not an empty upload", () => {
  assert.throws(() => mergeSarif([], "c"), /no SARIF run/);
});

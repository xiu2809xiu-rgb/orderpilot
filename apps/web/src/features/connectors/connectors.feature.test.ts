import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ROLES } from "@orderpilot/shared";
import { describe, expect, it } from "vitest";
import { sessionFor } from "@/test/fixtures";
import { menuFor } from "../nav";
import { allFeatures, reachableFeatures } from "../registry";
import locale from "../../locales/en/connectors.json";

const here = import.meta.dirname;

describe("the Connectors feature", () => {
  it("is a real page, no longer planned", () => {
    const feature = allFeatures.find((f) => f.id === "connectors");
    expect(feature?.planned).toBeUndefined();
    expect(feature?.permission).toBe("settings.manage");
  });

  it("is in the menu of the System admin and of no other role", () => {
    const reachable = reachableFeatures(allFeatures, false);
    for (const role of ROLES) {
      const paths = menuFor(sessionFor(role), reachable).map((e) => e.to);
      expect(paths.includes("/connectors"), role).toBe(role === "SYSTEM_ADMIN");
    }
  });
});

function leaves(value: unknown, prefix = ""): string[] {
  if (typeof value === "string") return [prefix];
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, inner]) =>
    leaves(inner, prefix === "" ? key : `${prefix}.${key}`),
  );
}

describe("the connectors text", () => {
  const sources = readdirSync(here)
    .filter((name) => /\.tsx?$/.test(name) && !name.includes(".test."))
    .map((name) => readFileSync(join(here, name), "utf8"))
    .join("\n");

  it("has no key that nothing uses", () => {
    const unused = leaves(locale).filter((key) => {
      if (sources.includes(`"${key}"`)) return false;
      if (sources.includes(`"connectors:${key}"`)) return false;
      // A key built from a value, such as kinds.names.<kind>: its prefix is written in the source.
      const dot = key.lastIndexOf(".");
      return !(dot > 0 && sources.includes(`\`${key.slice(0, dot + 1)}$`));
    });
    expect(unused).toEqual([]);
  });

  it("names the statuses it words in one table", () => {
    expect(Object.keys(locale.status).sort()).toEqual([
      "degraded",
      "down",
      "unknown",
      "up",
    ]);
  });
});
